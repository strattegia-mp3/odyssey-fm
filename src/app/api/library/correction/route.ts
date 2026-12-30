import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { normalizeMusicBrainzId } from "@/lib/services/music-normalization";
import { MusicBrainzRateLimitError, resolveMusicMetadata } from "@/lib/services/musicbrainz";

export const runtime = "nodejs";

// Corrections never edit shared metadata or the original ListenBrainz fields.
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ ok: false, error: "Faça login para revisar metadados." }, { status: 401 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ ok: false, error: "Formato inválido." }, { status: 415 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "Solicitação inválida." }, { status: 400 });
  const userId = session.user.id;
  if (body.action === "undo") {
    if (typeof body.correctionId !== "string" || body.correctionId.length > 100) return NextResponse.json({ ok: false, error: "Correção inválida." }, { status: 400 });
    try {
      const result = await prisma.$transaction(async (tx) => {
        const correction = await tx.metadataCorrection.findFirst({ where: { id: body.correctionId, userId, revertedAt: null } });
        if (!correction) return null;
        const latest = await tx.metadataCorrection.findFirst({ where: { userId, trackName: correction.trackName, artistName: correction.artistName, releaseName: correction.releaseName, recordingMbid: correction.recordingMbid, revertedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
        if (latest?.id !== correction.id) return null;
        const updated = await tx.listenBrainzListen.updateMany({
          where: { userId, trackName: correction.trackName, artistName: correction.artistName, releaseName: correction.releaseName, recordingMbid: correction.recordingMbid, musicMetadataId: correction.newMetadataId },
          data: { musicMetadataId: correction.previousMetadataId },
        });
        if (!updated.count) return null;
        await tx.metadataCorrection.update({ where: { id: correction.id }, data: { revertedAt: new Date() } });
        return { updated: updated.count, metadataId: correction.previousMetadataId };
      });
      return result ? NextResponse.json({ ok: true, data: result }) : NextResponse.json({ ok: false, error: "A associação mudou ou já foi desfeita. Atualize a página." }, { status: 409 });
    } catch (error) { console.error("[metadata correction undo]", error); return NextResponse.json({ ok: false, error: "Não foi possível desfazer a correção." }, { status: 500 }); }
  }
  const identity = body.identity;
  if (!identity || typeof identity.trackName !== "string" || !identity.trackName || identity.trackName.length > 500 || typeof identity.artistName !== "string" || !identity.artistName || identity.artistName.length > 500 || (identity.releaseName !== null && (typeof identity.releaseName !== "string" || identity.releaseName.length > 500)) || (identity.recordingMbid !== null && (typeof identity.recordingMbid !== "string" || identity.recordingMbid.length > 80)) || (identity.musicMetadataId !== null && (typeof identity.musicMetadataId !== "string" || identity.musicMetadataId.length > 100))) {
    return NextResponse.json({ ok: false, error: "Identidade da faixa inválida." }, { status: 400 });
  }
  if (body.action === "status") {
    if (!identity.musicMetadataId) return NextResponse.json({ ok: true, data: null });
    try {
      const where = { userId, trackName: identity.trackName, artistName: identity.artistName, releaseName: identity.releaseName, recordingMbid: identity.recordingMbid };
      const [owned, correction] = await Promise.all([
        prisma.listenBrainzListen.findFirst({ where: { ...where, musicMetadataId: identity.musicMetadataId }, select: { id: true } }),
        prisma.metadataCorrection.findFirst({ where: { ...where, newMetadataId: identity.musicMetadataId, revertedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true } }),
      ]);
      return NextResponse.json({ ok: true, data: owned ? correction : null });
    } catch (error) { console.error("[metadata correction status]", error); return NextResponse.json({ ok: false, error: "Não foi possível consultar a revisão." }, { status: 500 }); }
  }
  const mbid = typeof body.recordingMbid === "string" ? normalizeMusicBrainzId(body.recordingMbid) : null;
  if (!mbid || !["preview", "apply"].includes(body.action)) return NextResponse.json({ ok: false, error: "Informe um ID de gravação MusicBrainz válido." }, { status: 400 });
  try {
    const where = { userId, trackName: identity.trackName, artistName: identity.artistName, releaseName: identity.releaseName, recordingMbid: identity.recordingMbid, musicMetadataId: identity.musicMetadataId };
    const [owned, cached] = await Promise.all([
      prisma.listenBrainzListen.findFirst({ where, select: { id: true } }),
      prisma.musicMetadata.findUnique({ where: { recordingMbid: mbid }, select: { id: true, title: true, artistName: true, albumName: true, durationMs: true, recordingMbid: true, status: true } }),
    ]);
    if (!owned) return NextResponse.json({ ok: false, error: "A faixa não está mais disponível na sua biblioteca." }, { status: 404 });
    if (cached && cached.status !== "RESOLVED") return NextResponse.json({ ok: false, error: "Essa gravação ainda não possui dados seguros no catálogo." }, { status: 409 });
    const resolved = cached ? null : await resolveMusicMetadata({ recordingMbid: mbid, trackName: identity.trackName, artistName: identity.artistName, releaseName: identity.releaseName });
    if (!cached && !resolved) return NextResponse.json({ ok: false, error: "Não encontramos essa gravação no MusicBrainz." }, { status: 404 });
    const candidate = cached ?? { id: null, title: resolved!.title, artistName: resolved!.artistName, albumName: resolved!.albumName, durationMs: resolved!.durationMs, recordingMbid: resolved!.recordingMbid, status: "RESOLVED" };
    if (body.action === "preview") return NextResponse.json({ ok: true, data: candidate });
    if (!body.expected || body.expected.recordingMbid !== mbid || body.expected.title !== candidate.title || body.expected.artistName !== candidate.artistName || body.expected.albumName !== candidate.albumName || body.expected.durationMs !== candidate.durationMs) return NextResponse.json({ ok: false, error: "Os dados da gravação mudaram. Confira a prévia novamente." }, { status: 409 });
    let candidateId = candidate.id;
    if (!candidateId && resolved) {
      try {
        const created = await prisma.musicMetadata.create({ data: { lookupKey: `mbid:${mbid}`, canonicalKey: null, recordingMbid: resolved.recordingMbid, releaseMbid: resolved.releaseMbid, releaseGroupMbid: resolved.releaseGroupMbid, artistMbids: resolved.artistMbids, title: resolved.title, artistName: resolved.artistName, albumName: resolved.albumName, releaseDate: resolved.releaseDate, durationMs: resolved.durationMs, tags: resolved.tags, coverArtUrl: resolved.coverArtUrl, source: resolved.source, confidence: resolved.confidence, qualityScore: resolved.qualityScore, qualityFlags: resolved.qualityFlags, status: "RESOLVED", resolvedAt: new Date(), qualityCheckedAt: new Date() }, select: { id: true } });
        candidateId = created.id;
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
        return NextResponse.json({ ok: false, error: "O catálogo mudou durante a revisão. Confira a prévia novamente." }, { status: 409 });
      }
    }
    if (!candidateId) return NextResponse.json({ ok: false, error: "Não foi possível preparar a gravação." }, { status: 503 });
    if (identity.musicMetadataId === candidateId) return NextResponse.json({ ok: false, error: "Esta gravação já está vinculada." }, { status: 409 });
    const confirmedId = candidateId;
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.listenBrainzListen.updateMany({ where, data: { musicMetadataId: confirmedId } });
      if (!updated.count) return null;
      const correction = await tx.metadataCorrection.create({ data: { userId, trackName: identity.trackName, artistName: identity.artistName, releaseName: identity.releaseName, recordingMbid: identity.recordingMbid, previousMetadataId: identity.musicMetadataId, newMetadataId: confirmedId } });
      return { updated: updated.count, correctionId: correction.id, metadataId: confirmedId };
    });
    return result ? NextResponse.json({ ok: true, data: result }) : NextResponse.json({ ok: false, error: "A faixa mudou durante a revisão. Atualize e tente novamente." }, { status: 409 });
  } catch (error) {
    if (error instanceof MusicBrainzRateLimitError) return NextResponse.json({ ok: false, error: "O MusicBrainz pediu uma pausa. Tente novamente em instantes." }, { status: 503 });
    console.error("[metadata correction]", error); return NextResponse.json({ ok: false, error: "Não foi possível revisar a associação." }, { status: 500 });
  }
}
