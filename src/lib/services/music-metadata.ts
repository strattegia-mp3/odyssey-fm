import "server-only";

import prisma from "@/lib/prisma";
import {
  createMusicLookupKey,
  MusicBrainzRateLimitError,
  resolveMusicMetadata,
} from "@/lib/services/musicbrainz";
import { createCanonicalMusicKey } from "@/lib/services/music-normalization";

type PendingListen = {
  recordingMbid: string | null;
  trackName: string;
  artistName: string;
  releaseName: string | null;
};

function sameListenWhere(userId: string, listen: PendingListen) {
  return { userId, musicMetadataId: null, recordingMbid: listen.recordingMbid, trackName: listen.trackName, artistName: listen.artistName, releaseName: listen.releaseName };
}

function metadataPayload(result: NonNullable<Awaited<ReturnType<typeof resolveMusicMetadata>>>) {
  const checkedAt = new Date();
  return {
    recordingMbid: result.recordingMbid, releaseMbid: result.releaseMbid, releaseGroupMbid: result.releaseGroupMbid,
    artistMbids: result.artistMbids, title: result.title, artistName: result.artistName, albumName: result.albumName,
    releaseDate: result.releaseDate, durationMs: result.durationMs, tags: result.tags, coverArtUrl: result.coverArtUrl,
    source: result.source, confidence: result.confidence, canonicalKey: result.canonicalKey,
    qualityScore: result.qualityScore, qualityFlags: result.qualityFlags, status: "RESOLVED" as const,
    resolvedAt: checkedAt, qualityCheckedAt: checkedAt,
  };
}

export type MusicEnrichmentResult = {
  attempted: number; resolved: number; linked: number; noMatch: number; failed: number;
  remaining: number; rateLimited: boolean; retryAfterMs: number | null;
};

/** Enrich a bounded set of recordings after each page. The canonical text key
 * safely merges punctuation/accent variants, while the resolver requires a
 * strong title and artist match before public metadata can be persisted. */
export async function enrichPendingMusicMetadata(userId: string, batchSize = 20): Promise<MusicEnrichmentResult> {
  const rawPending = await prisma.listenBrainzListen.findMany({
    where: { userId, musicMetadataId: null },
    select: { recordingMbid: true, trackName: true, artistName: true, releaseName: true },
    orderBy: { listenedAt: "desc" }, take: 500,
  });
  // Keep distinct source spellings: a single MBID may have several variants,
  // each of which needs its own updateMany predicate.
  const candidates = [...new Map(rawPending.map((listen) => [JSON.stringify([listen.recordingMbid, listen.trackName, listen.artistName, listen.releaseName]), listen])).values()].slice(0, Math.min(batchSize, 25));
  const lookupKeys = [...new Set(candidates.map(createMusicLookupKey))];
  const canonicalKeys = [...new Set(candidates.map(createCanonicalMusicKey))];
  const cached = candidates.length ? await prisma.musicMetadata.findMany({
    where: { OR: [{ lookupKey: { in: lookupKeys } }, { canonicalKey: { in: canonicalKeys } }] },
    select: { id: true, lookupKey: true, canonicalKey: true, status: true },
  }) : [];
  const byLookup = new Map(cached.map((metadata) => [metadata.lookupKey, metadata]));
  const byCanonical = new Map(cached.flatMap((metadata) => metadata.canonicalKey ? [[metadata.canonicalKey, metadata] as const] : []));
  // Reuse known results first. New MusicBrainz lookups are bounded per request
  // so a slow public service does not make each imported page time out.
  const ordered = [...candidates].sort((a, b) => Number(Boolean(byLookup.get(createMusicLookupKey(b)) ?? byCanonical.get(createCanonicalMusicKey(b)))) - Number(Boolean(byLookup.get(createMusicLookupKey(a)) ?? byCanonical.get(createCanonicalMusicKey(a)))));
  let resolved = 0, linked = 0, noMatch = 0, failed = 0, rateLimited = false;
  let retryAfterMs: number | null = null;
  let externalRequests = 0;
  const deadline = Date.now() + 8_000;

  for (const listen of ordered) {
    if (Date.now() >= deadline) break;
    const lookupKey = createMusicLookupKey(listen);
    const canonicalKey = createCanonicalMusicKey(listen);
    try {
      let metadata = byLookup.get(lookupKey) ?? byCanonical.get(canonicalKey) ?? null;
      if (!metadata && externalRequests >= 3) continue;
      if (!metadata) externalRequests += 1;
      const result = metadata ? null : await resolveMusicMetadata(listen);
      const metadataSelect = { id: true, lookupKey: true, canonicalKey: true, status: true } as const;
      if (!metadata && result?.recordingMbid) metadata = await prisma.musicMetadata.findUnique({ where: { recordingMbid: result.recordingMbid }, select: metadataSelect });
      if (!metadata && result?.canonicalKey) metadata = await prisma.musicMetadata.findUnique({ where: { canonicalKey: result.canonicalKey }, select: metadataSelect });
      if (!metadata) {
        try {
          metadata = await prisma.musicMetadata.create({
            data: result ? { lookupKey, ...metadataPayload(result) } : {
              lookupKey, canonicalKey, title: listen.trackName, artistName: listen.artistName, albumName: listen.releaseName,
              artistMbids: [], tags: [], source: "TEXT_SEARCH", status: "NO_MATCH", confidence: 0,
              qualityScore: 0, qualityFlags: ["no_safe_match"], resolvedAt: new Date(), qualityCheckedAt: new Date(),
            },
            select: metadataSelect,
          });
        } catch (error) {
          // Another request can resolve the same public recording meanwhile.
          // Re-read only unique-key conflicts; never hide unrelated failures.
          if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
          metadata = await prisma.musicMetadata.findFirst({ where: { OR: [{ lookupKey }, { canonicalKey }, ...(result?.recordingMbid ? [{ recordingMbid: result.recordingMbid }] : [])] }, select: metadataSelect });
          if (!metadata) throw error;
        }
      }
      byLookup.set(lookupKey, metadata);
      byCanonical.set(canonicalKey, metadata);
      const update = await prisma.listenBrainzListen.updateMany({ where: sameListenWhere(userId, listen), data: { musicMetadataId: metadata.id } });
      linked += update.count;
      if (metadata.status === "RESOLVED") resolved += 1; else noMatch += 1;
    } catch (error) {
      if (error instanceof MusicBrainzRateLimitError) { rateLimited = true; retryAfterMs = error.retryAfterMs; break; }
      failed += 1;
      console.error("[Music metadata enrichment]", error);
      // Do not repeatedly hammer the same failed lookup within this request.
      retryAfterMs = 30_000;
      break;
    }
  }

  const remaining = await prisma.listenBrainzListen.count({ where: { userId, musicMetadataId: null } });
  return { attempted: resolved + noMatch + failed + Number(rateLimited), resolved, linked, noMatch, failed, remaining, rateLimited, retryAfterMs };
}
