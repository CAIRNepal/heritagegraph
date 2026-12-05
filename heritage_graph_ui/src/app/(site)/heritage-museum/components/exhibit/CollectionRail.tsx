'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { IconFilterOff, IconSearch, IconX } from '@tabler/icons-react';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

import { HG_CATEGORY_CONFIG, NODE_TYPE_CONFIG, type GraphNode, type HgCategory } from '../../heritage-data';
import { NodeGlyph } from '../../node-icons';
import { heroImageOf, sizedImage, useExhibitWords, yearOf } from './exhibit-utils';

interface RecordThumbProps {
  node: GraphNode;
  size: 'sm' | 'md';
}

/** Square thumbnail, or the record type's glyph when there is no usable photo. */
export function RecordThumb({ node, size }: RecordThumbProps) {
  // 0: sized thumbnail, 1: original upload, 2: give up and show the glyph.
  const [stage, setStage] = useState(0);
  const original = heroImageOf(node);
  const src = original ? (stage === 0 ? sizedImage(original, 120) : original) : undefined;
  const cfg = NODE_TYPE_CONFIG[node.nodeType];
  useEffect(() => setStage(0), [original]);
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden bg-muted',
        size === 'md' ? 'size-12' : 'size-[34px]',
      )}
      aria-hidden="true"
    >
      {src && stage < 2 ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setStage((s) => s + 1)} className="size-full object-cover" />
      ) : (
        <span className="grid size-[60%] place-items-center rounded-full" style={{ background: cfg?.color }}>
          <NodeGlyph nodeType={node.nodeType} size={size === 'md' ? 15 : 11} color="var(--node-glyph)" />
        </span>
      )}
    </span>
  );
}

interface CollectionRailProps {
  allNodes: GraphNode[];
  visibleNodes: GraphNode[];
  selectedId: string | null;
  onSelect: (node: GraphNode) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  kind: HgCategory | null;
  onKindChange: (kind: HgCategory | null) => void;
  /** Which collection is showing and its sources; only in the phone sheet, where the page bar has no room for them. */
  controls?: ReactNode;
  /** The filter beside the kind menu (the period). */
  filters?: ReactNode;
  /** The collection is still arriving: show the list's shape, not "Nothing matches". */
  loading?: boolean;
  /** True when a filter other than search and kind is on. */
  otherFiltersActive?: boolean;
  /** Clear every filter, not only search and kind. */
  onResetFilters?: () => void;
}

const ALL_KINDS = '__all';

/**
 * The collection, always in view: search, two filter menus, and a list of
 * every record with its thumbnail, kind and date. The list gets the rail's
 * height; everything above it fits in about 130px. Up/Down moves through the
 * list and opens each record as it goes, so the list doubles as an index.
 */
export function CollectionRail({
  allNodes,
  visibleNodes,
  selectedId,
  onSelect,
  searchQuery,
  onSearchChange,
  kind,
  onKindChange,
  controls,
  filters,
  otherFiltersActive = false,
  loading = false,
  onResetFilters,
}: CollectionRailProps) {
  const tx = useTranslations('heritageMuseum.exhibit');
  const tf = useTranslations('heritageMuseum.filters');
  const words = useExhibitWords();
  const listRef = useRef<HTMLUListElement>(null);

  const counts: Partial<Record<HgCategory, number>> = {};
  for (const n of allNodes) counts[n.hgCategory] = (counts[n.hgCategory] ?? 0) + 1;
  const kinds = (Object.keys(HG_CATEGORY_CONFIG) as HgCategory[]).filter((k) => counts[k]);

  // Keep the open record in view when it changes from elsewhere (map, Next).
  // Scrolls the list only: scrollIntoView also scrolled every ancestor,
  // including the page, which slid the museum's top under the site header.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !el) return;
    // The list is `relative`, so offsetTop is measured from its top edge.
    const top = el.offsetTop;
    const outOfView = top < list.scrollTop || top + el.offsetHeight > list.scrollTop + list.clientHeight;
    // Centred, so the records either side of it are in view too.
    if (outOfView) list.scrollTop = top - (list.clientHeight - el.offsetHeight) / 2;
    // allNodes: once the collection arrives, the default record needs scrolling to as well.
  }, [selectedId, allNodes]);

  const filtered = Boolean(searchQuery || kind || otherFiltersActive);
  const reset = () => {
    onSearchChange('');
    onKindChange(null);
    onResetFilters?.();
  };

  const move = (from: HTMLElement, step: 1 | -1) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-id]') ?? [])];
    const k = items.indexOf(from as HTMLButtonElement);
    const next = items[Math.max(0, Math.min(items.length - 1, k + step))];
    if (!next || next === from) return;
    next.focus();
    const node = visibleNodes.find((n) => n.id === next.dataset.id);
    if (node) onSelect(node);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {controls ? <div className="border-b border-border px-4 py-3">{controls}</div> : null}
      <div className="grid gap-2.5 border-b border-border px-4 pt-4 pb-3">
        <div role="search" className="relative">
          <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <label htmlFor="museum-search" className="sr-only">
            {tx('searchLabel')}
          </label>
          <input
            id="museum-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) onSearchChange('');
            }}
            placeholder={tx('searchPlaceholder')}
            autoComplete="off"
            className="h-10 w-full border border-border bg-card pr-9 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-2 focus:outline-ring [&::-webkit-search-cancel-button]:appearance-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={tx('clearSearch')}
              className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted"
            >
              <IconX className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select value={kind ?? ALL_KINDS} onValueChange={(v) => onKindChange(v === ALL_KINDS ? null : (v as HgCategory))}>
            <SelectTrigger size="sm" aria-label={tx('kindsLabel')} className="w-full min-w-0 rounded-none bg-card">
              <SelectValue>
                {kind ? (
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: HG_CATEGORY_CONFIG[kind].color }} aria-hidden />
                    <span className="truncate">{HG_CATEGORY_CONFIG[kind].label}</span>
                  </span>
                ) : (
                  tf('allKinds')
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="start" className="rounded-none">
              <SelectItem value={ALL_KINDS}>
                <span className="flex w-full items-baseline gap-2">
                  {tf('allKinds')}
                  <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{allNodes.length}</span>
                </span>
              </SelectItem>
              {kinds.map((k) => (
                <SelectItem key={k} value={k}>
                  <span className="flex w-full items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: HG_CATEGORY_CONFIG[k].color }} aria-hidden />
                    {HG_CATEGORY_CONFIG[k].label}
                    <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{counts[k]}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {filters}
        </div>
        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-muted-foreground">
          <p aria-live="polite" className="tabular-nums">
            {tx('count', {
              shown: visibleNodes.length,
              total: allNodes.length,
              withPhoto: visibleNodes.filter((n) => heroImageOf(n)).length,
            })}
          </p>
          {filtered ? (
            <button
              type="button"
              onClick={reset}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
            >
              <IconFilterOff className="size-3.5" aria-hidden />
              {tf('clear')}
            </button>
          ) : null}
        </div>
      </div>

      <ul ref={listRef} className="relative min-h-0 flex-1 overflow-auto p-1.5">
        {loading && allNodes.length === 0 ? (
          // Still loading: the shape of the list, not "Nothing matches".
          Array.from({ length: 8 }, (_, i) => (
            <li key={i} aria-hidden className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3 p-1.5">
              <span className="size-12 animate-pulse bg-muted motion-reduce:animate-none" />
              <span className="grid gap-1.5">
                <span className="h-3 w-3/4 animate-pulse bg-muted motion-reduce:animate-none" />
                <span className="h-2.5 w-1/3 animate-pulse bg-muted motion-reduce:animate-none" />
              </span>
            </li>
          ))
        ) : visibleNodes.length === 0 ? (
          <li className="grid justify-items-start gap-3 px-3 py-6 text-sm text-muted-foreground">
            <IconSearch className="size-5" aria-hidden />
            {tx('noMatches')}
            <button
              type="button"
              onClick={reset}
              className="cursor-pointer border border-border bg-card px-3 py-1.5 text-foreground hover:bg-muted"
            >
              {tx('resetFilters')}
            </button>
          </li>
        ) : (
          visibleNodes.map((n) => {
            const y = yearOf(n);
            const current = n.id === selectedId;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  data-id={n.id}
                  aria-current={current}
                  onClick={() => onSelect(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      move(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
                    }
                  }}
                  className={cn(
                    'grid w-full cursor-pointer grid-cols-[48px_minmax(0,1fr)] items-center gap-3 border border-transparent p-1.5 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    current && 'border-border bg-muted hover:bg-muted',
                  )}
                >
                  <RecordThumb node={n} size="md" />
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight font-medium text-foreground">{n.label}</span>
                    {n.labelNe ? (
                      <span lang="ne" className="block font-devanagari text-xs text-foreground">
                        {n.labelNe}
                      </span>
                    ) : null}
                    <span className="block text-xs text-muted-foreground">
                      {words.typeLabel(n)}
                      {y != null ? ` · ${words.year(y)}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
