"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Album,
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  Disc3,
  Filter,
  Loader2,
  Music2,
  Search,
  Sparkles,
  Tag,
  X,
  Bookmark,
  Trash2,
} from "lucide-react";

import { Header } from "@/components/ThemeLanguageToggle";
import { useLibraryExplorer } from "@/hooks/useOdyssey";
import type { LibraryFilters, LibraryTrackScope, LibraryTrackSort } from "@/types";
import { emptyLibraryFilters, libraryUrl, parseLibraryView, readSavedLibraryViews, type SavedLibraryView } from "@/lib/library-navigation";

const emptyFilters = emptyLibraryFilters;
const sortOptions = new Set<LibraryTrackSort>(["plays", "least_played", "recent", "oldest", "duration", "shortest", "title", "artist"]);

const scopes: Array<{ value: LibraryTrackScope; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "epic", label: "Épicas" },
  { value: "duration", label: "Com duração" },
  { value: "enriched", label: "Enriquecidas" },
  { value: "unmatched", label: "Aguardando dados" },
  { value: "missing_duration", label: "Sem duração" },
  { value: "missing_mbid", label: "Sem identificação" },
  { value: "missing_cover", label: "Sem link de capa" },
  { value: "missing_date", label: "Sem data" },
  { value: "missing_tags", label: "Sem tags" },
];

function relativeDate(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const days = Math.floor(diff / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `${days} dias atrás`;
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric" }).format(new Date(iso)).replace(".", "");
}

export default function LibraryPage() {
  const router = useRouter();
  const { status, data: session } = useSession();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<LibraryTrackScope>("all");
  const [sort, setSort] = useState<LibraryTrackSort>("plays");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<LibraryFilters>(emptyFilters);
  const [draft, setDraft] = useState<LibraryFilters>(emptyFilters);
  const [filterError, setFilterError] = useState("");
  const [ready, setReady] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [savedViews, setSavedViews] = useState<SavedLibraryView[]>([]);
  const [lastView, setLastView] = useState<string | null>(null);
  const [viewName, setViewName] = useState("");
  const [viewMessage, setViewMessage] = useState("");
  const [viewsLoadedFor, setViewsLoadedFor] = useState<string | null>(null);
  const scrollRestored = useRef(false);
  const userId = session?.user?.id;
  const { data, error, isLoading, isValidating, mutate } = useLibraryExplorer({ query: searchQuery, scope, sort, page, filters, enabled: status === "authenticated" && ready });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextQuery = (params.get("q") ?? "").slice(0, 120);
    const nextScope = params.get("scope") as LibraryTrackScope | null;
    const nextSort = params.get("sort") as LibraryTrackSort | null;
    const nextPage = Number(params.get("page"));
    const nextFilters = { ...emptyFilters };
    for (const key of Object.keys(nextFilters) as Array<keyof LibraryFilters>) nextFilters[key] = (params.get(key) ?? "").slice(0, 120);
    // Restore browser URL state after hydration; the server cannot read the client URL here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuery(nextQuery); setSearchQuery(nextQuery);
    if (nextScope && scopes.some((item) => item.value === nextScope)) setScope(nextScope);
    if (nextSort && sortOptions.has(nextSort)) setSort(nextSort);
    if (Number.isSafeInteger(nextPage) && nextPage > 0) setPage(nextPage);
    setDraft(nextFilters); setFilters(nextFilters); setReady(true);
  }, []);

  useEffect(() => {
    if (!userId) return;
    try {
      const stored = readSavedLibraryViews(window.localStorage.getItem(`odyssey:library:views:${userId}`));
      const last = window.localStorage.getItem(`odyssey:library:last:${userId}`);
      // Client-side storage is isolated per authenticated account and never trusted as a route.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSavedViews(stored); setLastView(last && parseLibraryView(last) ? last : null); setViewsLoadedFor(userId);
    } catch {
      setSavedViews([]); setLastView(null); setViewsLoadedFor(userId);
      setViewMessage("Não foi possível acessar as explorações salvas neste navegador.");
    }
  }, [userId]);

  const currentUrl = libraryUrl(query, scope, sort, page, filters);
  useEffect(() => {
    if (!ready || !userId || viewsLoadedFor !== userId || currentUrl === "/library") return;
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(`odyssey:library:last:${userId}`, currentUrl); setLastView(currentUrl); } catch { /* Browsing still works without storage. */ }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [currentUrl, ready, userId, viewsLoadedFor]);

  useEffect(() => {
    if (!ready || !userId || !data || isValidating || query !== searchQuery || scrollRestored.current) return;
    try {
      const key = `odyssey:library:scroll:${userId}`;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      const saved: unknown = JSON.parse(raw);
      if (!saved || typeof saved !== "object") { window.sessionStorage.removeItem(key); return; }
      const position = saved as { url?: unknown; y?: unknown; at?: unknown };
      if (typeof position.at !== "number" || Date.now() - position.at > 30 * 60_000 || position.at > Date.now() || typeof position.y !== "number" || !Number.isFinite(position.y) || position.y < 0) { window.sessionStorage.removeItem(key); return; }
      if (position.url !== currentUrl) return;
      scrollRestored.current = true;
      window.sessionStorage.removeItem(key);
      const y = position.y;
      window.requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }));
    } catch { /* Storage or scrolling may be unavailable. */ }
  }, [currentUrl, data, isValidating, query, ready, searchQuery, userId]);

  useEffect(() => {
    if (ready) window.history.replaceState(window.history.state, "", libraryUrl(query, scope, sort, page, filters));
  }, [ready, query, scope, sort, page, filters]);

  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [router, status]);

  const activeScope = useMemo(() => scopes.find((item) => item.value === scope), [scope]);
  const resetPage = (nextScope: LibraryTrackScope) => { setScope(nextScope); setPage(1); };
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const changeDraft = (key: keyof LibraryFilters, value: string) => { setDraft((current) => ({ ...current, [key]: value })); setFilterError(""); };
  const applyFilters = () => {
    const numberValid = (value: string, max: number, integer = false) => !value || (/^\d+(?:\.\d+)?$/.test(value) && Number(value) <= max && (!integer || Number.isInteger(Number(value))));
    if ((draft.from && draft.to && draft.from > draft.to) || !numberValid(draft.minMinutes, 10_080) || !numberValid(draft.maxMinutes, 10_080) || !numberValid(draft.minPlays, 10_000_000, true) || (draft.minMinutes && draft.maxMinutes && Number(draft.minMinutes) > Number(draft.maxMinutes))) {
      setFilterError("Confira o período e os limites de duração e escutas."); return;
    }
    setFilters({ ...draft, artist: draft.artist.trim().slice(0, 120), album: draft.album.trim().slice(0, 120) }); setPage(1); setFilterError("");
  };

  const applySavedView = (url: string) => {
    const view = parseLibraryView(url);
    if (!view) { setViewMessage("Esta exploração salva não é válida."); return; }
    setQuery(view.query); setSearchQuery(view.query); setScope(view.scope); setSort(view.sort); setPage(view.page); setFilters(view.filters); setDraft(view.filters); setFilterError("");
    setViewMessage("Exploração aplicada. Os resultados estão sendo atualizados.");
  };

  const saveView = () => {
    const name = viewName.trim();
    if (!name) { setViewMessage("Dê um nome à exploração antes de salvá-la."); return; }
    if (!userId || viewsLoadedFor !== userId) { setViewMessage("Aguarde a conta ser carregada para salvar."); return; }
    if (savedViews.length >= 20) { setViewMessage("Limite de 20 explorações salvas. Remova uma para adicionar outra."); return; }
    if (savedViews.some((view) => view.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) { setViewMessage("Já existe uma exploração com esse nome."); return; }
    const next = [...savedViews, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name, url: libraryUrl(query, scope, sort, 1, filters) }];
    try { window.localStorage.setItem(`odyssey:library:views:${userId}`, JSON.stringify(next)); setSavedViews(next); setViewName(""); setViewMessage("Exploração salva neste navegador."); }
    catch { setViewMessage("Não foi possível salvar neste navegador. Verifique as permissões de armazenamento."); }
  };

  const removeView = (id: string) => {
    if (!userId) return;
    const next = savedViews.filter((view) => view.id !== id);
    try { window.localStorage.setItem(`odyssey:library:views:${userId}`, JSON.stringify(next)); setSavedViews(next); setViewMessage("Exploração removida."); }
    catch { setViewMessage("Não foi possível remover a exploração neste navegador."); }
  };

  const rememberPosition = () => {
    if (!userId) return;
    try { window.sessionStorage.setItem(`odyssey:library:scroll:${userId}`, JSON.stringify({ url: currentUrl, y: window.scrollY, at: Date.now() })); } catch { /* Navigation remains available. */ }
  };

  if (status === "loading" || !ready) return <main aria-label="Carregando biblioteca" className="min-h-dvh bg-[var(--bg-base)] px-4 py-20"><div className="mx-auto max-w-7xl"><LibrarySkeleton /></div></main>;

  return (
    <div className="min-h-dvh bg-[var(--bg-base)]">
      <Header
        syncState={{ isSyncing: false, lastSyncedAt: null, error: null }}
        onSync={() => router.push("/sources")}
        syncLabel="Atualizar escutas"
      />
      <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:py-12">
        <Link href="/dashboard" className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-accent)]">
          <ArrowLeft size={16} /> Voltar ao painel
        </Link>

        <section className="mt-8 overflow-hidden rounded-3xl border border-[var(--border-default)] bg-[linear-gradient(120deg,rgba(124,58,237,0.17),transparent_48%,rgba(34,211,238,0.07))] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-accent)]"><LibraryIcon /> Biblioteca completa</p>
              <h1 className="mt-3 font-display text-3xl font-bold text-[var(--text-primary)] sm:text-4xl">Explore cada detalhe da sua <span className="text-gradient-gold">odisseia musical.</span></h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">Explore os grupos de faixas encontrados nas suas escutas importadas, inclusive registros ainda aguardando metadados. Variações de nome ou lançamento podem aparecer separadas.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Insight label="Faixas" value={data?.facets.all ?? "—"} icon={<Music2 size={15} />} />
              <Insight label="Épicas" value={data?.facets.epic ?? "—"} icon={<Sparkles size={15} />} />
              <Insight label="Enriquecidas" value={data?.facets.enriched ?? "—"} icon={<Database size={15} />} />
            </div>
          </div>
          <div className="mt-6 grid gap-3 border-t border-white/5 pt-5 sm:grid-cols-3">
            <QualityInsight label="Alta confiança" value={data?.quality.verified} detail="correspondência automática" tone="cyan" />
            <QualityInsight label="Em análise" value={(data?.quality.pending ?? 0) + (data?.quality.review ?? 0)} detail="não entram como dado confirmado" tone="violet" />
            <QualityInsight label="Sem match seguro" value={data?.quality.unmatched} detail="histórico preservado sem inventar dados" tone="neutral" />
          </div>
        </section>

        {data && <section aria-labelledby="coverage-title" className="mt-7 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-accent)]">Qualidade da coleção</p><h2 id="coverage-title" className="mt-2 font-display text-2xl font-bold text-[var(--text-primary)]">Cobertura dos metadados</h2><p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">Veja o que já está disponível nas faixas importadas. Selecione um indicador para explorar o que falta.</p></div>
            <p className="text-xs text-[var(--text-secondary)]">Base: {data.facets.all.toLocaleString("pt-BR")} faixas agrupadas{filters.from || filters.to ? " no período" : ""}</p>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {([
              ["Duração", "missing_duration"], ["Identificação", "missing_mbid"], ["Link de capa", "missing_cover"], ["Data de lançamento", "missing_date"], ["Tags", "missing_tags"],
            ] as const).map(([label, key]) => {
              const total = data.facets.all;
              const missing = data.facets[key];
              const known = Math.max(0, total - missing);
              const percent = total ? Math.round(known / total * 100) : 0;
              return <button key={key} type="button" aria-pressed={scope === key} onClick={() => resetPage(key)} className={`min-w-0 rounded-xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${scope === key ? "border-violet-400/60 bg-violet-500/10" : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-violet-400/40"}`}>
                <span className="block text-xs font-medium text-[var(--text-secondary)]">{label}</span><span className="mt-2 block font-stat text-xl font-bold text-[var(--text-primary)]">{total ? `${percent}%` : "—"}</span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--text-secondary)]">{known.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}</span><span className="mt-2 block text-xs font-medium text-[var(--text-accent)]">{missing.toLocaleString("pt-BR")} sem dados</span>
              </button>;
            })}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">A cobertura considera o período selecionado, independentemente dos demais filtros. Um link de capa não garante que a imagem esteja disponível; dados ausentes não significam que a faixa não exista no MusicBrainz.</p>
        </section>}

        <section className="mt-7 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row">
            <label className="relative block flex-1">
              <span className="sr-only">Buscar faixa, artista, álbum ou tag</span>
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Buscar faixa, artista, álbum ou tag" className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] pl-10 pr-10 text-sm outline-none transition focus:border-[var(--border-accent)] focus:ring-2 focus:ring-violet-500/15" />
              {query && <button type="button" onClick={() => { setQuery(""); setPage(1); }} aria-label="Limpar busca" className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-white/5 hover:text-[var(--text-primary)]"><X size={15} /></button>}
            </label>
            <label className="flex h-12 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 text-xs text-[var(--text-secondary)]"><Filter size={15} /><span className="sr-only">Ordenar</span><select value={sort} onChange={(event) => { setSort(event.target.value as LibraryTrackSort); setPage(1); }} className="cursor-pointer bg-transparent pr-4 outline-none"><option value="plays">Mais ouvidas</option><option value="least_played">Menos ouvidas</option><option value="recent">Última escuta: recente</option><option value="oldest">Última escuta: antiga</option><option value="duration">Maior duração</option><option value="shortest">Menor duração</option><option value="title">Faixa: A–Z</option><option value="artist">Artista: A–Z</option></select></label>
          </div>
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {scopes.map((item) => {
              const count = data?.facets[item.value];
              return <button key={item.value} type="button" aria-pressed={scope === item.value} onClick={() => resetPage(item.value)} className={`inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${scope === item.value ? "border-violet-400/50 bg-violet-500/15 text-violet-100" : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-accent)] hover:text-[var(--text-primary)]"}`}><span>{item.label}</span>{typeof count === "number" && <span className="font-stat text-[0.65rem] opacity-70">{count.toLocaleString("pt-BR")}</span>}</button>;
            })}
          </div>
          {lastView && lastView !== currentUrl && <button type="button" onClick={() => applySavedView(lastView)} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-violet-400/30 px-3 text-sm font-semibold text-[var(--text-accent)] hover:bg-violet-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><Clock3 size={15} /> Retomar última exploração</button>}
          <details className="group mt-4 border-t border-[var(--border-subtle)] pt-4">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><span className="flex items-center gap-2"><Filter size={16} className="text-[var(--text-accent)]" /> Filtros avançados {activeFilters > 0 && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs text-violet-200">{activeFilters} ativos</span>}</span><ChevronRight size={16} className="transition-transform group-open:rotate-90" /></summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FilterInput label="Artista" value={draft.artist} onChange={(value) => changeDraft("artist", value)} placeholder="Nome do artista" />
              <FilterInput label="Álbum" value={draft.album} onChange={(value) => changeDraft("album", value)} placeholder="Nome do álbum" />
              <FilterInput label="Escutadas a partir de" type="date" value={draft.from} onChange={(value) => changeDraft("from", value)} />
              <FilterInput label="Escutadas até" type="date" value={draft.to} onChange={(value) => changeDraft("to", value)} />
              <FilterInput label="Duração mínima (min)" type="number" value={draft.minMinutes} onChange={(value) => changeDraft("minMinutes", value)} placeholder="Ex.: 8" step="0.1" />
              <FilterInput label="Duração máxima (min)" type="number" value={draft.maxMinutes} onChange={(value) => changeDraft("maxMinutes", value)} placeholder="Ex.: 20" step="0.1" />
              <FilterInput label="Mínimo de escutas" type="number" value={draft.minPlays} onChange={(value) => changeDraft("minPlays", value)} placeholder="Ex.: 10" step="1" />
            </div>
            <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">O período considera a data das escutas em UTC; contagens e ordenação refletem somente esse período. Filtros de duração excluem faixas sem duração conhecida. O detalhe da faixa mostra todo o histórico importado.</p>
            {filterError && <p role="alert" className="mt-3 text-sm text-red-300">{filterError}</p>}
            <div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={applyFilters} className="min-h-10 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">Aplicar filtros</button><button type="button" onClick={() => { setDraft(emptyFilters); setFilters(emptyFilters); setPage(1); setFilterError(""); }} className="min-h-10 rounded-xl border border-[var(--border-default)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">Limpar filtros</button></div>
          </details>
          <details className="group mt-4 border-t border-[var(--border-subtle)] pt-4">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><span className="flex items-center gap-2"><Bookmark size={16} className="text-[var(--text-accent)]" /> Suas explorações {savedViews.length > 0 && <span className="text-xs font-normal text-[var(--text-secondary)]">{savedViews.length} salvas</span>}</span><ChevronRight size={16} className="transition-transform group-open:rotate-90" /></summary>
            <div className="mt-3 space-y-4">
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">Guarde uma combinação de busca, ordenação e filtros para voltar a ela quando quiser. As explorações ficam apenas neste navegador e nesta conta.</p>
              <form onSubmit={(event) => { event.preventDefault(); saveView(); }} className="flex flex-col gap-2 sm:flex-row sm:items-end"><label className="min-w-0 flex-1 text-xs font-medium text-[var(--text-secondary)]">Nome da exploração<input value={viewName} onChange={(event) => setViewName(event.target.value)} maxLength={60} placeholder="Ex.: Épicas para revisitar" className="mt-2 h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400" /></label><button type="submit" disabled={!userId || viewsLoadedFor !== userId} className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50">Salvar filtros atuais</button></form>
              {savedViews.length > 0 ? <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">{savedViews.map((view) => <li key={view.id} className="flex items-center gap-2 py-2"><button type="button" onClick={() => applySavedView(view.url)} className="min-h-10 min-w-0 flex-1 break-words rounded-lg px-2 text-left text-sm font-medium text-[var(--text-primary)] hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">{view.name}</button><button type="button" onClick={() => removeView(view.id)} aria-label={`Remover exploração ${view.name}`} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><Trash2 size={16} /></button></li>)}</ul> : <p className="text-sm text-[var(--text-secondary)]">Você ainda não salvou nenhuma exploração.</p>}
              {viewMessage && <p role="status" className="text-sm text-[var(--text-secondary)]">{viewMessage}</p>}
            </div>
          </details>
        </section>

        <section className="mt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-sm text-[var(--text-secondary)]"><span className="font-semibold text-[var(--text-primary)]">{data?.total.toLocaleString("pt-BR") ?? "—"}</span> resultados em <span className="text-[var(--text-accent)]">{activeScope?.label.toLocaleLowerCase()}</span></p>
            <p role="status" className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">{(isValidating || query !== searchQuery) ? <><Loader2 size={13} className="animate-spin" />Atualizando resultados…</> : filters.from || filters.to ? "Escutas agrupadas no período selecionado" : "Dados agregados das escutas importadas"}</p>
          </div>

          {isLoading && !data ? <LibrarySkeleton /> : error ? (
            <div className="rounded-2xl border border-red-500/25 bg-red-500/5 p-8 text-center text-sm text-red-200">Não foi possível carregar a biblioteca. <button type="button" onClick={() => void mutate()} className="cursor-pointer font-semibold underline">Tentar novamente</button></div>
          ) : data?.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-default)] p-12 text-center"><Disc3 className="mx-auto text-[var(--text-tertiary)]" size={28} /><p className="mt-3 font-semibold text-[var(--text-primary)]">Nenhuma faixa encontrada</p><p className="mt-1 text-sm text-[var(--text-secondary)]">Ajuste sua busca ou seus filtros para explorar outro recorte.</p><button type="button" onClick={() => { setQuery(""); setSearchQuery(""); setScope("all"); setDraft(emptyFilters); setFilters(emptyFilters); setPage(1); setFilterError(""); }} className="mt-4 min-h-10 rounded-lg border border-[var(--border-default)] px-4 text-sm font-semibold text-[var(--text-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">Limpar busca e filtros</button></div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <div className="hidden grid-cols-[minmax(18rem,1.4fr)_minmax(10rem,0.8fr)_auto_auto_auto] gap-5 border-b border-[var(--border-subtle)] px-5 py-3 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)] md:grid"><span>Faixa</span><span>Álbum e metadados</span><span>Duração</span><span>Escutas</span><span className="sr-only">Detalhes</span></div>
              <div className="divide-y divide-[var(--border-subtle)]">{data?.items.map((track) => <LibraryRow key={track.key} track={track} returnTo={currentUrl} onNavigate={rememberPosition} />)}</div>
            </div>
          )}
        </section>

        {data && data.totalPages > 1 && <nav aria-label="Paginação da biblioteca" className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3"><p className="text-xs text-[var(--text-secondary)]">Página <b className="text-[var(--text-primary)]">{data.page}</b> de {data.totalPages}</p><div className="flex gap-2"><button type="button" disabled={data.page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-default)] px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={14} /> Anterior</button><button type="button" disabled={data.page === data.totalPages} onClick={() => setPage((value) => Math.min(data.totalPages, value + 1))} className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-default)] px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40">Próxima <ChevronRight size={14} /></button></div></nav>}
      </main>
    </div>
  );
}

function LibraryIcon() { return <Album size={15} />; }

function FilterInput({ label, value, onChange, type = "text", placeholder, step }: { label: string; value: string; onChange: (value: string) => void; type?: "text" | "date" | "number"; placeholder?: string; step?: string }) {
  return <label className="min-w-0 text-xs font-medium text-[var(--text-secondary)]"><span>{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={type === "number" ? 0 : undefined} maxLength={type === "text" ? 120 : undefined} step={step} className="mt-2 h-11 w-full min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--border-accent)] focus:ring-2 focus:ring-violet-500/20" /></label>;
}

function Insight({ label, value, icon }: { label: string; value: number | string; icon: React.ReactNode }) {
  return <div className="min-w-28 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 px-3 py-2.5"><p className="flex items-center gap-1.5 text-[0.65rem] uppercase tracking-wide text-[var(--text-tertiary)]">{icon}{label}</p><p className="mt-1 font-stat text-lg font-bold text-[var(--text-primary)]">{typeof value === "number" ? value.toLocaleString("pt-BR") : value}</p></div>;
}

function QualityInsight({ label, value, detail, tone }: { label: string; value?: number; detail: string; tone: "cyan" | "violet" | "neutral" }) {
  const color = tone === "cyan" ? "text-cyan-200" : tone === "violet" ? "text-violet-200" : "text-[var(--text-secondary)]";
  return <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/45 px-3 py-3"><p className="text-[0.67rem] font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)]">{label}</p><p className={`mt-1 font-stat text-xl font-bold ${color}`}>{value?.toLocaleString("pt-BR") ?? "—"}</p><p className="mt-0.5 text-[0.68rem] text-[var(--text-tertiary)]">{detail}</p></div>;
}

function LibraryRow({ track, returnTo, onNavigate }: { track: import("@/types").LibraryTrack; returnTo: string; onNavigate: () => void }) {
  const epic = (track.durationMs ?? 0) >= 8 * 60 * 1000;
  const params = new URLSearchParams();
  if (track.identity.musicMetadataId) params.set("metadataId", track.identity.musicMetadataId);
  params.set("track", track.identity.trackName);
  params.set("artist", track.identity.artistName);
  if (track.identity.releaseName) params.set("release", track.identity.releaseName);
  if (track.identity.recordingMbid) params.set("recordingMbid", track.identity.recordingMbid);
  params.set("returnTo", returnTo);
  return <article className="grid gap-4 px-4 py-4 transition-colors hover:bg-white/[0.025] sm:px-5 md:grid-cols-[minmax(18rem,1.4fr)_minmax(10rem,0.8fr)_auto_auto_auto] md:items-center md:gap-5">
    <div className="flex min-w-0 gap-3">
      <AlbumCover key={track.metadata.coverArtUrl ?? "missing"} url={track.metadata.coverArtUrl} />
      <div className="min-w-0"><p title={track.title} className="break-words font-semibold leading-snug text-[var(--text-primary)] [overflow-wrap:anywhere]">{track.title}</p><p title={track.artist} className="mt-0.5 break-words text-sm text-[var(--text-secondary)] [overflow-wrap:anywhere]">{track.artist}</p><div className="mt-2 flex flex-wrap gap-1.5">{epic && <Badge tone="gold">Épica</Badge>}{track.metadata.quality === "verified" ? <Badge tone="cyan">Alta confiança</Badge> : track.metadata.quality === "review" ? <Badge tone="neutral">Em revisão</Badge> : track.metadata.status === "pending" ? <Badge tone="neutral">Aguardando dados</Badge> : <Badge tone="neutral">Sem match seguro</Badge>}</div></div>
    </div>
    <div className="min-w-0"><p title={track.album ?? undefined} className="break-words text-sm text-[var(--text-secondary)] [overflow-wrap:anywhere]">{track.album ?? "Lançamento não informado"}</p><div className="mt-1 flex flex-wrap gap-1.5">{track.metadata.releaseDate && <span className="inline-flex items-center gap-1 text-[0.68rem] text-[var(--text-tertiary)]"><CalendarDays size={11} />{track.metadata.releaseDate.slice(0, 4)}</span>}{track.metadata.tags.slice(0, 2).map((tag) => <span key={tag} className="inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[0.65rem] text-violet-200"><Tag size={10} />{tag}</span>)}</div></div>
    <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"><Clock3 size={14} className="text-[var(--text-tertiary)]" /><span className={epic ? "font-semibold text-amber-200" : ""}>{track.durationFormatted}</span></div>
    <div className="text-left md:text-right"><p className="font-stat text-lg font-bold text-[var(--text-primary)]">{track.playCount.toLocaleString("pt-BR")}</p><p className="text-[0.68rem] text-[var(--text-tertiary)]">última: {relativeDate(track.lastPlayedAt)}</p></div>
    <Link prefetch={false} onNavigate={onNavigate} href={`/library/track?${params.toString()}`} aria-label={`Ver detalhes de ${track.title}`} className="inline-flex h-9 w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-violet-400/50 hover:bg-violet-500/10 hover:text-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><span>Detalhes</span><ChevronRight size={14} /></Link>
  </article>;
}

function AlbumCover({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return <div aria-hidden="true" className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
    <Music2 size={18} className="text-[var(--text-accent)]" />
    {/* The archive already supplies a thumbnail; load it directly to avoid server-side image transformations. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {url && !failed && <img src={url} alt="" width={48} height={48} loading="lazy" decoding="async" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />}
  </div>;
}

function Badge({ tone, children }: { tone: "gold" | "cyan" | "neutral"; children: React.ReactNode }) {
  const styles = tone === "gold" ? "border-amber-400/25 bg-amber-400/10 text-amber-200" : tone === "cyan" ? "border-cyan-400/25 bg-cyan-400/10 text-cyan-100" : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-tertiary)]";
  return <span className={`rounded-full border px-2 py-0.5 text-[0.62rem] font-semibold ${styles}`}>{children}</span>;
}

function LibrarySkeleton() { return <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"><div className="space-y-3">{Array.from({ length: 8 }).map((_, index) => <div key={index} className="flex gap-3 rounded-xl p-2"><div className="skeleton h-12 w-12 rounded-xl" /><div className="flex-1 space-y-2"><div className="skeleton h-4 w-1/3 rounded" /><div className="skeleton h-3 w-1/4 rounded" /></div><div className="skeleton h-5 w-12 rounded" /></div>)}</div></div>; }
