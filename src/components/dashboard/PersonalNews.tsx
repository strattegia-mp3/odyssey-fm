"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, ChevronRight, Settings2, X } from "lucide-react";
import { buildDashboardNews, createNewsSnapshot, parseNewsSnapshot, type NewsCategory, type NewsSnapshot } from "@/lib/dashboard-news";
import type { DashboardData } from "@/types";

const categories: Array<{ id: NewsCategory; label: string }> = [
  { id: "listens", label: "Histórico importado" },
  { id: "artists", label: "Artistas" },
  { id: "tracks", label: "Faixas revisitadas" },
  { id: "milestones", label: "Marcos de escutas" },
];

type NewsState = { previous: NewsSnapshot | null; current: NewsSnapshot; storageAvailable: boolean };

export function PersonalNews({ userId, dashboard }: { userId: string; dashboard: DashboardData }) {
  const [news, setNews] = useState<NewsState | null>(null);
  const [enabled, setEnabled] = useState<NewsCategory[]>(categories.map((category) => category.id));
  const [dismissed, setDismissed] = useState<NewsCategory[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [preferenceError, setPreferenceError] = useState(false);
  const baseline = useRef<{ userId: string; value: NewsSnapshot | null } | null>(null);

  useEffect(() => {
    const current = createNewsSnapshot(dashboard, new Date());
    if (!current) return;
    let storageAvailable = true;
    if (baseline.current?.userId !== userId) {
      let previous: NewsSnapshot | null = null;
      try {
        previous = parseNewsSnapshot(window.localStorage.getItem(`odyssey:news:snapshot:${userId}`));
        const raw = window.localStorage.getItem(`odyssey:news:preferences:${userId}`);
        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const known = new Set(categories.map((category) => category.id));
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setEnabled([...new Set(parsed.filter((value): value is NewsCategory => typeof value === "string" && known.has(value as NewsCategory)))]);
          }
        }
      } catch { storageAvailable = false; }
      baseline.current = { userId, value: previous };
    }
    try { window.localStorage.setItem(`odyssey:news:snapshot:${userId}`, JSON.stringify(current)); } catch { storageAvailable = false; }
    setNews({ previous: baseline.current.value, current, storageAvailable });
  }, [dashboard, userId]);

  const toggleCategory = (category: NewsCategory) => {
    const next = enabled.includes(category) ? enabled.filter((item) => item !== category) : [...enabled, category];
    setEnabled(next);
    try { window.localStorage.setItem(`odyssey:news:preferences:${userId}`, JSON.stringify(next)); setPreferenceError(false); }
    catch { setPreferenceError(true); }
  };

  if (!news) return null;
  const allItems = buildDashboardNews(news.previous, news.current);
  const items = allItems.filter((item) => enabled.includes(item.category) && !dismissed.includes(item.category));
  const date = news.previous ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(news.previous.observedAt)) : null;

  return <section aria-labelledby="personal-news-title" className="glass-card overflow-hidden">
    <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
      <div className="min-w-0"><h2 id="personal-news-title" className="flex items-center gap-2 font-display text-xl font-bold text-[var(--text-primary)]"><Bell size={19} className="shrink-0 text-[var(--text-accent)]" /> Novidades da sua jornada</h2><p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">{date ? `Comparação com sua visita neste navegador em ${date}.` : "Sua primeira visita neste navegador será o ponto de partida para as próximas novidades."}</p></div>
      <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)} className="min-h-10 rounded-lg border border-[var(--border-subtle)] px-3 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">{collapsed ? "Mostrar novidades" : "Recolher"}</button>
    </div>
    {!collapsed && <div className="border-t border-[var(--border-subtle)] px-5 pb-5 sm:px-6 sm:pb-6">
      {!news.storageAvailable && <p role="status" className="mt-4 text-sm text-amber-200">O armazenamento do navegador está indisponível. A comparação entre visitas pode não funcionar.</p>}
      {items.length ? <ul className="divide-y divide-[var(--border-subtle)]">{items.map((item) => <li key={item.category} className="flex items-start gap-3 py-4"><div className="min-w-0 flex-1"><Link href={item.href} className="inline-flex items-center gap-1 break-words text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--text-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><span className="[overflow-wrap:anywhere]">{item.title}</span><ChevronRight size={15} className="shrink-0" /></Link><p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">{item.detail}</p></div><button type="button" aria-label={`Dispensar: ${item.title}`} onClick={() => setDismissed((current) => [...current, item.category])} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><X size={17} /></button></li>)}</ul> : <p className="py-5 text-sm leading-relaxed text-[var(--text-secondary)]">{!news.previous ? "Volte depois de atualizar suas escutas para acompanhar as mudanças." : allItems.length && enabled.length === 0 ? "Todas as categorias estão desativadas. Escolha o que deseja acompanhar abaixo." : allItems.length ? "Não há mais destaques visíveis nesta visita. Você pode ajustar as categorias abaixo." : "Ainda não há mudanças comparáveis para mostrar. Atualize suas escutas e volte mais tarde."}</p>}
      <details className="border-t border-[var(--border-subtle)] pt-3"><summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><Settings2 size={15} /> Escolher novidades</summary><fieldset className="mt-2 flex flex-wrap gap-x-5 gap-y-3"><legend className="sr-only">Categorias de novidades</legend>{categories.map((category) => <label key={category.id} className="flex min-h-8 items-center gap-2 text-sm text-[var(--text-secondary)]"><input type="checkbox" checked={enabled.includes(category.id)} onChange={() => toggleCategory(category.id)} className="h-4 w-4 accent-violet-500" />{category.label}</label>)}</fieldset>{preferenceError && <p role="status" className="mt-3 text-xs text-amber-200">Sua escolha vale apenas nesta visita: não foi possível salvá-la no navegador.</p>}</details>
      <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">Dados já importados; não buscamos novidades em segundo plano. Artistas e faixas são comparados apenas entre os destaques disponíveis nas duas visitas. Uma importação de histórico antigo também pode alterar os totais. Preferências e comparação ficam neste navegador.</p>
    </div>}
  </section>;
}
