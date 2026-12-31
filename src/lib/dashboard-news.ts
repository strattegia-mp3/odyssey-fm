import type { DashboardData } from "@/types";

export type NewsCategory = "listens" | "artists" | "tracks" | "milestones";
export type NewsSnapshot = {
  version: 1;
  observedAt: string;
  totalListens: number;
  artists: Array<{ name: string; count: number }>;
  tracks: Array<{ title: string; artist: string; lastPlayedAt: string; count: number }>;
};
export type NewsItem = { category: NewsCategory; title: string; detail: string; href: string };

const normalize = (value: string) => value.trim().toLocaleLowerCase("pt-BR");
const trackKey = (track: { title: string; artist: string }) => JSON.stringify([normalize(track.artist), normalize(track.title)]);
const validCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

export function createNewsSnapshot(data: DashboardData, now: Date): NewsSnapshot | null {
  if (data.dataSource !== "listenbrainz" || !validCount(data.stats.totalListens) || !Number.isFinite(now.getTime())) return null;
  return {
    version: 1, observedAt: now.toISOString(), totalListens: data.stats.totalListens,
    artists: data.topArtists.slice(0, 6).filter((a) => a.name && validCount(a.totalPlayCount)).map((a) => ({ name: a.name.slice(0, 300), count: a.totalPlayCount })),
    tracks: data.topEpicTracks.slice(0, 50).filter((t) => t.title && t.artist && validCount(t.playCount) && validDate(t.lastPlayedAt)).map((t) => ({ title: t.title.slice(0, 300), artist: t.artist.slice(0, 300), lastPlayedAt: t.lastPlayedAt!, count: t.playCount })),
  };
}

export function parseNewsSnapshot(raw: string | null): NewsSnapshot | null {
  if (!raw || raw.length > 100_000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const s = value as NewsSnapshot;
    if (s.version !== 1 || !validDate(s.observedAt) || !validCount(s.totalListens) || !Array.isArray(s.artists) || s.artists.length > 6 || !Array.isArray(s.tracks) || s.tracks.length > 50) return null;
    if (!s.artists.every((a) => a && typeof a.name === "string" && a.name.length > 0 && a.name.length <= 300 && validCount(a.count))) return null;
    if (!s.tracks.every((t) => t && typeof t.title === "string" && t.title.length > 0 && t.title.length <= 300 && typeof t.artist === "string" && t.artist.length > 0 && t.artist.length <= 300 && validCount(t.count) && validDate(t.lastPlayedAt))) return null;
    return s;
  } catch { return null; }
}

export function buildDashboardNews(previous: NewsSnapshot | null, current: NewsSnapshot): NewsItem[] {
  if (!previous || Date.parse(previous.observedAt) > Date.parse(current.observedAt)) return [];
  const items: NewsItem[] = [];
  const delta = current.totalListens - previous.totalListens;
  if (delta > 0) items.push({ category: "listens", title: `Seu histórico cresceu em ${delta.toLocaleString("pt-BR")} registros`, detail: "Variação líquida de escutas salvas; pode incluir escutas antigas importadas agora.", href: "/sources" });
  const previousArtists = new Map(previous.artists.map((artist) => [normalize(artist.name), artist]));
  const growing = current.artists.flatMap((artist) => {
    const old = previousArtists.get(normalize(artist.name));
    return old && artist.count > old.count ? [{ ...artist, delta: artist.count - old.count }] : [];
  }).sort((a, b) => b.delta - a.delta)[0];
  if (growing) items.push({ category: "artists", title: `${growing.name} ganhou espaço no seu histórico`, detail: `Saldo de ${growing.delta.toLocaleString("pt-BR")} escutas a mais entre os artistas destacados no painel.`, href: `/library?${new URLSearchParams({ artist: growing.name })}` });
  const oldTracks = new Map<string, typeof previous.tracks>();
  for (const track of previous.tracks) oldTracks.set(trackKey(track), [...(oldTracks.get(trackKey(track)) ?? []), track]);
  const currentCounts = new Map<string, number>();
  for (const track of current.tracks) currentCounts.set(trackKey(track), (currentCounts.get(trackKey(track)) ?? 0) + 1);
  const revisited = current.tracks.filter((track) => {
    const old = oldTracks.get(trackKey(track));
    if (old?.length !== 1 || currentCounts.get(trackKey(track)) !== 1 || track.count <= old[0].count) return false;
    const last = Date.parse(track.lastPlayedAt);
    return last > Date.parse(previous.observedAt) && last <= Date.parse(current.observedAt) && last - Date.parse(old[0].lastPlayedAt) >= 90 * 86_400_000;
  }).sort((a, b) => Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt))[0];
  if (revisited) items.push({ category: "tracks", title: `Você voltou a ouvir ${revisited.title}`, detail: `${revisited.artist} · a última data observada na visita anterior era há pelo menos 90 dias em relação à nova escuta.`, href: `/library?${new URLSearchParams({ q: `${revisited.title} ${revisited.artist}` })}` });
  const milestones = [[1, "Primeira nota"], [100, "Cem ecos"], [1_000, "Mil histórias"], [10_000, "Cronista sonoro"]] as const;
  const reached = milestones.filter(([target]) => previous.totalListens < target && current.totalListens >= target);
  if (reached.length) items.push({ category: "milestones", title: reached.length === 1 ? `Marco alcançado: ${reached[0][1]}` : `${reached.length} marcos de escutas alcançados`, detail: `${reached.map(([, title]) => title).join(" · ")} — com base no total de registros importados.`, href: "/achievements" });
  return items;
}
