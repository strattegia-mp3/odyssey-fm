import type { LibraryFilters, LibraryTrackScope, LibraryTrackSort } from "@/types";

export const emptyLibraryFilters: LibraryFilters = { artist: "", album: "", from: "", to: "", minMinutes: "", maxMinutes: "", minPlays: "" };
const validScopes = new Set<LibraryTrackScope>(["all", "epic", "duration", "enriched", "unmatched", "missing_duration", "missing_mbid", "missing_cover", "missing_date", "missing_tags"]);
const validSorts = new Set<LibraryTrackSort>(["plays", "least_played", "recent", "oldest", "duration", "shortest", "title", "artist"]);

export type LibraryView = { query: string; scope: LibraryTrackScope; sort: LibraryTrackSort; page: number; filters: LibraryFilters };
export type SavedLibraryView = { id: string; name: string; url: string };

export function libraryUrl(query: string, scope: LibraryTrackScope, sort: LibraryTrackSort, page: number, filters: LibraryFilters) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (scope !== "all") params.set("scope", scope);
  if (sort !== "plays") params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  for (const [key, value] of Object.entries(filters)) if (value.trim()) params.set(key, value.trim());
  const search = params.toString();
  return search ? `/library?${search}` : "/library";
}

/** Only accepts local library URLs and known parameters; stored data is untrusted. */
export function parseLibraryView(url: string): LibraryView | null {
  if (url !== "/library" && !url.startsWith("/library?")) return null;
  if (url.length > 2048 || url.includes("#")) return null;
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  const scope = params.get("scope") as LibraryTrackScope | null;
  const sort = params.get("sort") as LibraryTrackSort | null;
  const rawPage = Number(params.get("page"));
  const filters = { ...emptyLibraryFilters };
  for (const key of Object.keys(filters) as Array<keyof LibraryFilters>) filters[key] = (params.get(key) ?? "").slice(0, 120);
  return { query: (params.get("q") ?? "").slice(0, 120), scope: scope && validScopes.has(scope) ? scope : "all", sort: sort && validSorts.has(sort) ? sort : "plays", page: Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1, filters };
}

export function readSavedLibraryViews(raw: string | null): SavedLibraryView[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is SavedLibraryView => Boolean(item && typeof item.id === "string" && item.id.length <= 100 && typeof item.name === "string" && item.name.trim() && item.name.length <= 60 && typeof item.url === "string" && parseLibraryView(item.url))).slice(0, 20);
  } catch { return []; }
}
