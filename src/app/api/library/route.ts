import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import type {
  ApiResult,
  LibraryPage,
  LibraryTrack,
  LibraryTrackScope,
  LibraryTrackSort,
} from "@/types";

export const runtime = "nodejs";

const EPIC_DURATION_MS = 8 * 60 * 1000;
const PAGE_SIZE = 25;

const scopes = new Set<LibraryTrackScope>(["all", "epic", "duration", "enriched", "unmatched", "missing_duration", "missing_mbid", "missing_cover", "missing_date", "missing_tags"]);
const sorts = new Set<LibraryTrackSort>(["plays", "least_played", "recent", "oldest", "duration", "shortest", "title", "artist"]);

function formatDuration(durationMs: number | null) {
  if (!durationMs) return "—";
  const seconds = Math.round(durationMs / 1_000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Returns aggregated recordings rather than raw scrobbles. This keeps the
 * explorer useful for large ListenBrainz histories while still including
 * records that have not received MusicBrainz metadata yet.
 */
export async function GET(request: NextRequest): Promise<NextResponse<ApiResult<LibraryPage>>> {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = request.nextUrl;
  const query = (searchParams.get("q") ?? "").trim().slice(0, 120).toLocaleLowerCase("pt-BR");
  const requestedScope = searchParams.get("scope") as LibraryTrackScope | null;
  const requestedSort = searchParams.get("sort") as LibraryTrackSort | null;
  const scope = requestedScope && scopes.has(requestedScope) ? requestedScope : "all";
  const sort = requestedSort && sorts.has(requestedSort) ? requestedSort : "plays";
  const requestedPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const artistFilter = (searchParams.get("artist") ?? "").trim().slice(0, 120).toLocaleLowerCase("pt-BR");
  const albumFilter = (searchParams.get("album") ?? "").trim().slice(0, 120).toLocaleLowerCase("pt-BR");
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const dateValid = (value: string) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
  const readNumber = (key: string, max: number, integer = false) => {
    const raw = searchParams.get(key);
    if (!raw) return null;
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return Number.NaN;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= max && (!integer || Number.isInteger(n)) ? n : Number.NaN;
  };
  const minMinutes = readNumber("minMinutes", 10_080);
  const maxMinutes = readNumber("maxMinutes", 10_080);
  const minPlays = readNumber("minPlays", 10_000_000, true);
  if (!dateValid(from) || !dateValid(to) || (from && to && from > to) || [minMinutes, maxMinutes, minPlays].some((value) => value !== null && Number.isNaN(value)) || (minMinutes !== null && maxMinutes !== null && minMinutes > maxMinutes)) {
    return NextResponse.json({ ok: false, error: "Revise o período e os valores dos filtros." }, { status: 400 });
  }

  try {
    const grouped = await prisma.listenBrainzListen.groupBy({
      by: ["musicMetadataId", "recordingMbid", "trackName", "artistName", "releaseName"],
      where: { userId: session.user.id, ...(from || to ? { listenedAt: { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) } : {}) } } : {}) },
      _count: { _all: true },
      _sum: { durationMs: true },
      _max: { durationMs: true, listenedAt: true },
    });

    const metadataIds = [...new Set(grouped.map((row) => row.musicMetadataId).filter((id): id is string => Boolean(id)))];
    const metadataRows = metadataIds.length
      ? await prisma.musicMetadata.findMany({
        where: { id: { in: metadataIds } },
        // Filtering and sorting need these fields for the full library. The
        // heavier display-only metadata is loaded just for the requested page.
        select: { id: true, durationMs: true, title: true, artistName: true, albumName: true, status: true, qualityScore: true, confidence: true, recordingMbid: true, tags: true },
      })
      : [];
    const metadataById = new Map(metadataRows.map((row) => [row.id, row]));
    // Fetch only IDs for coverage, not every cover URL and release date.
    const [withCover, withDate] = metadataIds.length ? await Promise.all([
      prisma.musicMetadata.findMany({ where: { id: { in: metadataIds }, coverArtUrl: { not: null } }, select: { id: true } }),
      prisma.musicMetadata.findMany({ where: { id: { in: metadataIds }, releaseDate: { not: null } }, select: { id: true } }),
    ]) : [[], []];
    const coverIds = new Set(withCover.map((row) => row.id));
    const dateIds = new Set(withDate.map((row) => row.id));

    const allItems: LibraryTrack[] = grouped.map((row) => {
      const metadata = row.musicMetadataId ? metadataById.get(row.musicMetadataId) ?? null : null;
      const durationMs = Math.max(row._max.durationMs ?? 0, metadata?.durationMs ?? 0) || null;
      const title = metadata?.title ?? row.trackName;
      const artist = metadata?.artistName ?? row.artistName;
      const album = metadata?.albumName ?? row.releaseName;
      const status = metadata?.status === "RESOLVED"
        ? "resolved"
        : metadata?.status === "NO_MATCH"
          ? "unmatched"
          : "pending";
      const quality = status === "resolved"
        ? (metadata?.qualityScore ?? metadata?.confidence ?? 0) >= 90 ? "verified" : "review"
        : status === "unmatched" ? "unmatched" : "pending";
      return {
        key: `${row.musicMetadataId ?? row.recordingMbid ?? "text"}:${row.artistName}:${row.trackName}:${row.releaseName ?? ""}`,
        identity: {
          musicMetadataId: row.musicMetadataId,
          recordingMbid: row.recordingMbid,
          trackName: row.trackName,
          artistName: row.artistName,
          releaseName: row.releaseName,
        },
        title,
        artist,
        album,
        recordingMbid: metadata?.recordingMbid ?? row.recordingMbid,
        durationMs,
        durationFormatted: formatDuration(durationMs),
        playCount: row._count._all,
        totalListeningTimeMs: Number(row._sum.durationMs ?? 0),
        lastPlayedAt: row._max.listenedAt?.toISOString() ?? new Date(0).toISOString(),
        metadata: {
          status,
          releaseDate: null,
          tags: metadata?.tags ?? [],
          coverArtUrl: null,
          confidence: metadata?.confidence ?? null,
          qualityScore: metadata?.qualityScore ?? null,
          qualityFlags: [],
          quality,
          source: null,
        },
      };
    });

    const matchesScope = (item: LibraryTrack, value: LibraryTrackScope) => {
      if (value === "epic") return (item.durationMs ?? 0) >= EPIC_DURATION_MS;
      if (value === "duration") return item.durationMs !== null;
      if (value === "enriched") return item.metadata.status === "resolved";
      if (value === "unmatched") return item.metadata.status !== "resolved";
      if (value === "missing_duration") return item.durationMs === null;
      if (value === "missing_mbid") return !item.recordingMbid;
      if (value === "missing_cover") return !item.identity.musicMetadataId || !coverIds.has(item.identity.musicMetadataId);
      if (value === "missing_date") return !item.identity.musicMetadataId || !dateIds.has(item.identity.musicMetadataId);
      if (value === "missing_tags") return item.metadata.tags.length === 0;
      return true;
    };
    const facets = {
      all: allItems.length,
      epic: allItems.filter((item) => matchesScope(item, "epic")).length,
      duration: allItems.filter((item) => matchesScope(item, "duration")).length,
      enriched: allItems.filter((item) => matchesScope(item, "enriched")).length,
      unmatched: allItems.filter((item) => matchesScope(item, "unmatched")).length,
      missing_duration: allItems.filter((item) => matchesScope(item, "missing_duration")).length,
      missing_mbid: allItems.filter((item) => matchesScope(item, "missing_mbid")).length,
      missing_cover: allItems.filter((item) => matchesScope(item, "missing_cover")).length,
      missing_date: allItems.filter((item) => matchesScope(item, "missing_date")).length,
      missing_tags: allItems.filter((item) => matchesScope(item, "missing_tags")).length,
    };
    const quality = {
      verified: allItems.filter((item) => item.metadata.quality === "verified").length,
      review: allItems.filter((item) => item.metadata.quality === "review").length,
      pending: allItems.filter((item) => item.metadata.quality === "pending").length,
      unmatched: allItems.filter((item) => item.metadata.quality === "unmatched").length,
    };
    const filtered = allItems.filter((item) => {
      const searchable = `${item.title} ${item.artist} ${item.album ?? ""} ${item.metadata.tags.join(" ")}`.toLocaleLowerCase("pt-BR");
      return matchesScope(item, scope) && (!query || searchable.includes(query))
        && (!artistFilter || item.artist.toLocaleLowerCase("pt-BR").includes(artistFilter))
        && (!albumFilter || (item.album ?? "").toLocaleLowerCase("pt-BR").includes(albumFilter))
        && (minPlays === null || item.playCount >= minPlays)
        && ((minMinutes === null && maxMinutes === null) || (item.durationMs !== null && (minMinutes === null || item.durationMs >= minMinutes * 60_000) && (maxMinutes === null || item.durationMs <= maxMinutes * 60_000)));
    });
    filtered.sort((a, b) => {
      const tie = () => a.key.localeCompare(b.key, "pt-BR");
      if (sort === "recent") return new Date(b.lastPlayedAt).getTime() - new Date(a.lastPlayedAt).getTime() || tie();
      if (sort === "oldest") return new Date(a.lastPlayedAt).getTime() - new Date(b.lastPlayedAt).getTime() || tie();
      if (sort === "duration") return (b.durationMs ?? -1) - (a.durationMs ?? -1) || b.playCount - a.playCount || tie();
      if (sort === "shortest") return (a.durationMs ?? Number.MAX_SAFE_INTEGER) - (b.durationMs ?? Number.MAX_SAFE_INTEGER) || b.playCount - a.playCount || tie();
      if (sort === "title") return a.title.localeCompare(b.title, "pt-BR") || tie();
      if (sort === "artist") return a.artist.localeCompare(b.artist, "pt-BR") || a.title.localeCompare(b.title, "pt-BR") || tie();
      if (sort === "least_played") return a.playCount - b.playCount || tie();
      return b.playCount - a.playCount || new Date(b.lastPlayedAt).getTime() - new Date(a.lastPlayedAt).getTime() || tie();
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(requestedPage, totalPages);
    const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const pageIds = [...new Set(items.flatMap((item) => item.identity.musicMetadataId ? [item.identity.musicMetadataId] : []))];
    const pageMetadata = pageIds.length ? await prisma.musicMetadata.findMany({
      where: { id: { in: pageIds } },
      select: { id: true, releaseDate: true, coverArtUrl: true, qualityFlags: true, source: true },
    }) : [];
    const pageMetadataById = new Map(pageMetadata.map((row) => [row.id, row]));
    for (const item of items) {
      const metadata = item.identity.musicMetadataId ? pageMetadataById.get(item.identity.musicMetadataId) : undefined;
      if (!metadata) continue;
      item.metadata.releaseDate = metadata.releaseDate;
      item.metadata.coverArtUrl = metadata.coverArtUrl;
      item.metadata.qualityFlags = metadata.qualityFlags;
      item.metadata.source = metadata.source === "RECORDING_MBID" ? "recording_mbid" : metadata.source === "TEXT_SEARCH" ? "text_search" : null;
    }
    return NextResponse.json({ ok: true, data: { items, total: filtered.length, page, pageSize: PAGE_SIZE, totalPages, facets, quality } });
  } catch (error) {
    console.error("[GET /api/library]", error);
    return NextResponse.json({ ok: false, error: "Não foi possível carregar a biblioteca." }, { status: 500 });
  }
}
