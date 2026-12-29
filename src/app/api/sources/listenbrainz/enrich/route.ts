import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { enrichPendingMusicMetadata } from "@/lib/services/music-metadata";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Faça login para enriquecer sua biblioteca." }, { status: 401 });
  }

  try {
    const data = await enrichPendingMusicMetadata(session.user.id, 20);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[ListenBrainz enrichment]", error);
    return NextResponse.json({ ok: false, error: "O catálogo está temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });
  }
}
