/** Derived exclusively from already imported listens; no external calls. */
export type DiscoveryEvent = {
  listenedAt: Date;
  trackName: string;
  artistName: string;
  recordingMbid: string | null;
  musicMetadata: { status: string; recordingMbid: string | null; title: string; artistName: string } | null;
};

const DAY_MS = 86_400_000;
const normalize = (value: string) => value.trim().toLocaleLowerCase("pt-BR");

export function buildListeningDiscoveries(events: DiscoveryEvent[], periodStart: Date | null, latest: Date) {
  const artists = new Map<string, { name: string; first: number; selected: number; previous: number }>();
  const tracks = new Map<string, { title: string; artist: string; last: number; total: number; selected: number }>();
  const previousStart = periodStart ? periodStart.getTime() - (latest.getTime() - periodStart.getTime()) : null;
  for (const event of events) {
    const meta = event.musicMetadata?.status === "RESOLVED" ? event.musicMetadata : null;
    const artist = meta?.artistName || event.artistName;
    const title = meta?.title || event.trackName;
    const timestamp = event.listenedAt.getTime();
    const inPeriod = !periodStart || timestamp > periodStart.getTime();
    const inPrevious = periodStart && previousStart !== null && timestamp <= periodStart.getTime() && timestamp > previousStart;
    const artistKey = normalize(artist);
    const artistStats = artists.get(artistKey) ?? { name: artist, first: timestamp, selected: 0, previous: 0 };
    artistStats.first = Math.min(artistStats.first, timestamp);
    if (inPeriod) artistStats.selected += 1;
    if (inPrevious) artistStats.previous += 1;
    artists.set(artistKey, artistStats);
    const recordingId = meta?.recordingMbid || event.recordingMbid;
    const trackKey = recordingId ? `mbid:${recordingId}` : `text:${JSON.stringify([normalize(artist), normalize(title)])}`;
    const track = tracks.get(trackKey) ?? { title, artist, last: timestamp, total: 0, selected: 0 };
    track.last = Math.max(track.last, timestamp);
    track.total += 1;
    if (inPeriod) track.selected += 1;
    tracks.set(trackKey, track);
  }
  const byCount = <T extends { listens: number; name?: string; title?: string }>(a: T, b: T) => b.listens - a.listens || (a.name ?? a.title ?? "").localeCompare(b.name ?? b.title ?? "", "pt-BR");
  const discoveredArtists = periodStart ? [...artists.values()]
    .filter((artist) => artist.selected > 0 && artist.first > periodStart.getTime())
    .map((artist) => ({ name: artist.name, listens: artist.selected, firstListenAt: new Date(artist.first).toISOString() }))
    .sort(byCount).slice(0, 5) : [];
  const risingArtists = periodStart ? [...artists.values()]
    .filter((artist) => artist.previous >= 2 && artist.selected > artist.previous)
    .map((artist) => ({ name: artist.name, listens: artist.selected, previousListens: artist.previous }))
    .sort((a, b) => (b.listens - b.previousListens) - (a.listens - a.previousListens) || byCount(a, b)).slice(0, 5) : [];
  const forgottenTracks = [...tracks.entries()]
    .filter(([, track]) => track.total >= 3 && latest.getTime() - track.last >= 90 * DAY_MS)
    .map(([key, track]) => ({ key, title: track.title, artist: track.artist, listens: track.total, lastListenAt: new Date(track.last).toISOString() }))
    .sort(byCount).slice(0, 5);
  const topTracks = [...tracks.entries()].filter(([, track]) => track.selected > 0)
    .map(([key, track]) => ({ key, title: track.title, artist: track.artist, listens: track.selected }))
    .sort(byCount).slice(0, 5);
  return { discoveredArtists, risingArtists, forgottenTracks, topTracks };
}
