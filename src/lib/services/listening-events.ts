import "server-only";

import prisma from "@/lib/prisma";

/**
 * Histories may contain hundreds of thousands of listens but only a fraction
 * as many recordings. Fetch the compact listen rows and each referenced
 * metadata row once, rather than transferring the same metadata per listen.
 * Keep the original ordering and every event so all metrics remain exact.
 */
export async function getListeningEvents(userId: string) {
  const listens = await prisma.listenBrainzListen.findMany({
    where: { userId },
    select: {
      listenedAt: true,
      trackName: true,
      artistName: true,
      releaseName: true,
      recordingMbid: true,
      durationMs: true,
      musicMetadataId: true,
    },
    orderBy: { listenedAt: "desc" },
  });

  const ids = [...new Set(listens.flatMap((listen) => listen.musicMetadataId ? [listen.musicMetadataId] : []))];
  const metadataById = new Map<string, Awaited<ReturnType<typeof getMetadataBatch>>[number]>();
  // Bound both statement size and concurrency for large libraries.
  for (let offset = 0; offset < ids.length; offset += 4_000) {
    const batches = await Promise.all(
      Array.from({ length: Math.min(4, Math.ceil((ids.length - offset) / 1_000)) }, (_, index) =>
        getMetadataBatch(ids.slice(offset + index * 1_000, offset + (index + 1) * 1_000)),
      ),
    );
    for (const metadata of batches.flat()) metadataById.set(metadata.id, metadata);
  }

  return listens.map((listen) => ({
    ...listen,
    musicMetadata: listen.musicMetadataId ? metadataById.get(listen.musicMetadataId) ?? null : null,
  }));
}

function getMetadataBatch(ids: string[]) {
  return prisma.musicMetadata.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      recordingMbid: true,
      title: true,
      artistName: true,
      albumName: true,
      durationMs: true,
      tags: true,
      coverArtUrl: true,
      source: true,
      confidence: true,
      releaseDate: true,
    },
  });
}
