'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { IconChevronLeft, IconChevronRight, IconLayoutSidebarLeftExpand, IconRoute, IconX } from '@tabler/icons-react';
import { toast } from 'sonner';

import Link from 'next/link';

import { HgIcon } from '@/components/hg-icon';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useAtlasWords } from '@/app/(site)/atlas/components/atlas-words';
import type { MapCommand } from '@/app/(site)/atlas/components/AtlasMap';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { nearbyPlaces, placesOf, type AtlasPlace, type EraId } from '@/lib/heritage-atlas/atlas-model';
import { useAtlasRelief } from '@/lib/heritage-atlas/use-atlas-relief';
import { attachRelations, kgNeighborhoodToGraph } from '@/lib/heritage-museum/live-graph';
import {
  LENSES,
  eraCounts,
  filterCollection,
  parseMuseumParams,
  serializeMuseumParams,
  yearOfNode,
  type Lens,
} from '@/lib/heritage-museum/museum-state';
import { API_BASE, useHeritageCollection } from '@/lib/heritage-museum/use-heritage-collection';
import { fetchKgNeighborhood } from '@/lib/kg-graph';
import { downloadJson } from '@/lib/provenance';
import { cn } from '@/lib/utils';

import type { GraphData, GraphLink, GraphNode, HgCategory } from './heritage-data';
import { CollectionNotices, useCollectionErrorMessage } from './components/CollectionNotices';
import { MandalaLoader } from './components/MandalaLoader';
import { CollectionRail } from './components/exhibit/CollectionRail';
import { ExhibitView } from './components/exhibit/ExhibitView';
import { connectionsOf } from './components/exhibit/exhibit-utils';
import { RailControls } from './components/exhibit/RailControls';
import { MapLens } from './components/lenses/MapLens';
import { KeyboardHelp } from './components/museum/KeyboardHelp';
import { LENS_PANEL_ID, LensTabs } from './components/museum/LensTabs';
import { PeriodFilter } from './components/museum/PeriodFilter';
import { RecordPanel } from './components/museum/RecordPanel';
import { ResizeHandle } from './components/museum/ResizeHandle';
import { exportVisibleGraphPayload } from './utils/exportGraph';

/** The record panel sits beside the stage from this width; below it, under it. */
const WIDE_QUERY = '(min-width: 1280px)';
/** The collection rail is a column from this width; below it, a sheet. */
const RAIL_QUERY = '(min-width: 1024px)';
const EMPTY: GraphData = { nodes: [], links: [] };
const NEARBY_KM = 15;

/**
 * The Heritage Museum: one collection, as exhibits and on a map.
 *
 * The museum and the atlas used to be two pages over the same records, each
 * with its own selection and URL, so moving between "what is it" and "where is
 * it" lost the reader's place. Now the record stays open across both lenses —
 * exhibit and map — the collection rail and its filters stay put, and the
 * record panel says where, when, what is near and what the record rests on,
 * whichever lens is showing.
 */
export function HeritageMindMapClient() {
  const { data: session } = useSession();
  const t = useTranslations('heritageMuseum');
  const tx = useTranslations('heritageMuseum.exhibit');
  const tl = useTranslations('heritageMuseum.lenses');
  const { t: ta } = useAtlasWords();
  const router = useRouter();
  const searchParams = useSearchParams();
  const bootstrappedRef = useRef(false);
  const railW = useResizableWidth('hg-museum-rail-w', 304, 240, 520);
  const panelW = useResizableWidth('hg-museum-panel-w', 336, 280, 640);
  const wide = useMediaQuery(WIDE_QUERY);
  const railColumn = useMediaQuery(RAIL_QUERY);
  const messageFor = useCollectionErrorMessage();

  const collection = useHeritageCollection();
  const { graph: fullGraph, loading, error, liveLoading, liveError, setLiveGraph, retryLive, datasetMeta } = collection;
  const liveGraph = fullGraph;
  const { relief, altitudeAt } = useAtlasRelief();

  // ── View state (mirrored to the URL) ──────────────────────────────────────
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>('exhibit');
  const [kind, setKind] = useState<HgCategory | null>(null);
  const [era, setEra] = useState<EraId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // ── Transient UI state ───────────────────────────────────────────────────
  const [railOpen, setRailOpen] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [tour, setTour] = useState<{ stops: string[]; k: number } | null>(null);
  const [mapCommand, setMapCommand] = useState<(MapCommand & { n: number }) | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // ── Bootstrap from the URL ─────────────────────────────────────────────────
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    const initial = parseMuseumParams(new URLSearchParams(searchParams.toString()));
    setLens(initial.lens);
    if (initial.node) setSelectedId(initial.node);
    setKind(initial.kind);
    setEra(initial.era);
    setSearchQuery(initial.q);
    // Runs once: the URL seeds the view, then the view drives the URL.
  }, [searchParams]);

  // ── The collection, as listed ──────────────────────────────────────────────
  const visibleNodes = useMemo<GraphNode[]>(
    () => (fullGraph ? filterCollection(fullGraph.nodes, { kind, era, q: searchQuery }) : []),
    [fullGraph, kind, era, searchQuery],
  );
  const periodCounts = useMemo(() => eraCounts(fullGraph?.nodes ?? [], { kind, q: searchQuery }), [fullGraph, kind, searchQuery]);

  // Links per record, for choosing where the page opens.
  const degree = useMemo(() => {
    const d = new Map<string, number>();
    const idOf = (x: string | GraphNode) => (typeof x === 'string' ? x : x.id);
    for (const l of fullGraph?.links ?? []) {
      d.set(idOf(l.source), (d.get(idOf(l.source)) ?? 0) + 1);
      d.set(idOf(l.target), (d.get(idOf(l.target)) ?? 0) + 1);
    }
    return d;
  }, [fullGraph]);

  // The open record: the one asked for, else the best-connected record with a
  // photograph, so a first visit lands where every lens has something to show
  // rather than on whichever record sorts first.
  const selectedNode = useMemo<GraphNode | null>(() => {
    if (!fullGraph?.nodes.length) return null;
    const asked = selectedId ? fullGraph.nodes.find((n) => n.id === selectedId) : undefined;
    if (asked) return asked;
    const pool = visibleNodes.length ? visibleNodes : fullGraph.nodes;
    const photographed = pool.filter((n) => n.imageUrl || n.images?.length);
    const ranked = (photographed.length ? photographed : pool).slice().sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));
    return ranked[0] ?? null;
  }, [fullGraph, selectedId, visibleNodes, degree]);

  const connections = useMemo(
    () => (selectedNode && fullGraph ? connectionsOf(selectedNode, fullGraph) : []),
    [selectedNode, fullGraph],
  );

  // ── Places (for the map lens and the record panel) ────────────────────────
  const allPlaces = useMemo(() => (fullGraph ? placesOf(fullGraph.nodes) : []), [fullGraph]);
  const placeById = useMemo(() => new Map(allPlaces.map((p) => [p.node.id, p])), [allPlaces]);
  const visiblePlaces = useMemo(() => placesOf(visibleNodes), [visibleNodes]);
  const selectedPlace = selectedNode ? placeById.get(selectedNode.id) ?? null : null;
  const linkedPlaces = useMemo(
    () => connections.map((c) => placeById.get(c.other.id)).filter((p): p is AtlasPlace => Boolean(p)),
    [connections, placeById],
  );
  const nearby = useMemo(
    () => (selectedPlace ? nearbyPlaces(selectedPlace, allPlaces, NEARBY_KM, new Set(connections.map((c) => c.other.id))).slice(0, 6) : []),
    [selectedPlace, allPlaces, connections],
  );
  const datedCount = useMemo(() => visibleNodes.filter((n) => yearOfNode(n) != null).length, [visibleNodes]);

  // ── Moving around ──────────────────────────────────────────────────────────
  const select = useCallback((node: GraphNode) => {
    setSelectedId(node.id);
    setRailOpen(false);
    stageRef.current?.scrollTo({ top: 0 });
    // Below lg the page scrolls, not the stage: bring the record's top back
    // into view, under the site bar and the sticky lens toolbar.
    const root = rootRef.current;
    if (root && !window.matchMedia(RAIL_QUERY).matches) {
      const top = root.getBoundingClientRect().top + window.scrollY - 64;
      if (window.scrollY > top) window.scrollTo({ top });
    }
  }, []);
  const selectByUser = useCallback(
    (node: GraphNode) => {
      setTour(null);
      select(node);
    },
    [select],
  );

  const index = selectedNode ? visibleNodes.findIndex((n) => n.id === selectedNode.id) : -1;
  const prev = index > 0 ? visibleNodes[index - 1] : null;
  const next = index >= 0 && index < visibleNodes.length - 1 ? visibleNodes[index + 1] : null;

  const moveMap = useCallback((c: MapCommand) => setMapCommand((p) => ({ ...c, n: (p?.n ?? 0) + 1 })), []);
  const showConnectionsOnMap = useCallback(() => {
    if (!selectedPlace) return;
    setLens('map');
    moveMap({ kind: 'fit', points: [selectedPlace, ...linkedPlaces] });
  }, [selectedPlace, linkedPlaces, moveMap]);

  // ── A walk through time: the dated records in the current view, oldest first ──
  const startTour = useCallback(() => {
    const stops = visibleNodes
      .filter((n) => yearOfNode(n) != null)
      .sort((a, b) => yearOfNode(a)! - yearOfNode(b)!)
      .map((n) => n.id);
    if (!stops.length) return;
    setTour({ stops, k: 0 });
    setSelectedId(stops[0]);
    setRailOpen(false);
  }, [visibleNodes]);
  const tourStep = useCallback((d: 1 | -1) => {
    setTour((cur) => {
      if (!cur) return cur;
      const k = Math.max(0, Math.min(cur.stops.length - 1, cur.k + d));
      setSelectedId(cur.stops[k]);
      return { ...cur, k };
    });
  }, []);
  // One pager for both: Previous/Next walk the list, or the walk through time when one is on.
  const pager = tour
    ? {
        label: ta('tourStop', { k: tour.k + 1, n: tour.stops.length }),
        onPrev: tour.k > 0 ? () => tourStep(-1) : undefined,
        onNext: tour.k < tour.stops.length - 1 ? () => tourStep(1) : undefined,
      }
    : {
        label: index >= 0 ? tl('position', { k: index + 1, n: visibleNodes.length }) : null,
        onPrev: prev ? () => selectByUser(prev) : undefined,
        onNext: next ? () => selectByUser(next) : undefined,
      };

  // ── Keyboard: 1–2 lenses, / search, ←/→ previous/next, Esc ends a walk ─────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (railOpen || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const digit = Number(e.key);
      if (digit >= 1 && digit <= LENSES.length) {
        setLens(LENSES[digit - 1]);
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('museum-search')?.focus();
        return;
      }
      if (e.key === 'Escape' && tour) {
        setTour(null);
        return;
      }
      // Arrow keys belong to the list, the tabs and the map when those have focus.
      if (el.closest('ul, [role="tablist"], .leaflet-container')) return;
      if (e.key === 'ArrowRight') {
        if (tour) tourStep(1);
        else if (next) selectByUser(next);
      }
      if (e.key === 'ArrowLeft') {
        if (tour) tourStep(-1);
        else if (prev) selectByUser(prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [railOpen, next, prev, selectByUser, tour, tourStep]);

  // ── State → URL, for citable links ─────────────────────────────────────────
  useEffect(() => {
    if (!bootstrappedRef.current || !selectedNode) return;
    const query = serializeMuseumParams({ node: selectedNode.id, lens, kind, era, q: searchQuery });
    const target = `/heritage-museum?${query}`;
    if (target !== `/heritage-museum?${searchParams.toString()}`) router.replace(target, { scroll: false });
  }, [selectedNode, lens, kind, era, searchQuery, router, searchParams]);

  // ── Click-to-expand (live graph only) ─────────────────────────────────────
  const expandNode = useCallback(
    async (node: GraphNode) => {
      if (!API_BASE) return;
      setExpanding(true);
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const token = (session as any)?.accessToken as string | undefined;
        const resp = await fetchKgNeighborhood(API_BASE, node.id, token, { includeLux: 'linked' });
        const add = kgNeighborhoodToGraph(node.id, resp);
        const base = liveGraph ?? EMPTY;
        const nodeIds = new Set(base.nodes.map((n) => n.id));
        const newNodes = add.nodes.filter((n) => !nodeIds.has(n.id));
        const idOf = (x: string | GraphNode) => (typeof x === 'string' ? x : x.id);
        const linkKey = (l: GraphLink) => `${idOf(l.source)}→${idOf(l.target)}→${l.predicate}`;
        const seenLinks = new Set(base.links.map(linkKey));
        const newLinks = add.links.filter((l) => !seenLinks.has(linkKey(l)));
        if (!newNodes.length && !newLinks.length) {
          toast(t('expand.none', { name: node.label }));
          return;
        }
        setLiveGraph((prevGraph) => {
          const current = prevGraph ?? EMPTY;
          const have = new Set(current.nodes.map((n) => n.id));
          const haveLinks = new Set(current.links.map(linkKey));
          const nodes = [...current.nodes, ...newNodes.filter((n) => !have.has(n.id))];
          const links = [...current.links, ...newLinks.filter((l) => !haveLinks.has(linkKey(l)))];
          attachRelations(nodes, links);
          return { nodes, links };
        });
        toast.success(t('expand.added', { count: newNodes.length, name: node.label }));
      } catch (err) {
        console.error('heritage-museum: expand failed', err);
        toast.error(t('expand.failed', { name: node.label }));
      } finally {
        setExpanding(false);
      }
    },
    [session, liveGraph, setLiveGraph, t],
  );

  const handleExportJson = useCallback(() => {
    if (!fullGraph) return;
    const ids = new Set(visibleNodes.map((n) => n.id));
    const idOf = (x: string | GraphNode) => (typeof x === 'string' ? x : x.id);
    downloadJson(
      `heritagegraph-museum-live-${new Date().toISOString().slice(0, 10)}.json`,
      exportVisibleGraphPayload(
        { nodes: visibleNodes, links: fullGraph.links.filter((l) => ids.has(idOf(l.source)) && ids.has(idOf(l.target))) },
        datasetMeta,
      ),
    );
  }, [fullGraph, visibleNodes, datasetMeta]);

  const resetFilters = useCallback(() => {
    setSearchQuery('');
    setKind(null);
    setEra(null);
  }, []);

  // ── Pieces ─────────────────────────────────────────────────────────────────
  const sourceControls = (summary: boolean, title?: React.ReactNode) => (
    <RailControls
      liveLoading={liveLoading}
      liveApiBase={API_BASE}
      datasetMeta={datasetMeta}
      onExportJson={handleExportJson}
      showSummary={summary}
      title={title}
      className={title ? 'gap-3' : undefined}
    />
  );

  const rail = (
    <CollectionRail
      allNodes={fullGraph?.nodes ?? []}
      visibleNodes={visibleNodes}
      selectedId={selectedNode?.id ?? null}
      onSelect={selectByUser}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      kind={kind}
      onKindChange={setKind}
      onResetFilters={resetFilters}
      otherFiltersActive={era != null}
      loading={loading || liveLoading}
      controls={
        railColumn ? (
          // The column heads with what it lists: the museum, and which collection.
          sourceControls(false, <h1 className="font-serif text-xl leading-tight whitespace-nowrap text-foreground">{t('title')}</h1>)
        ) : (
          sourceControls(true)
        )
      }
      filters={<PeriodFilter era={era} onEra={setEra} counts={periodCounts} />}
    />
  );

  const panel =
    selectedNode && fullGraph ? (
      <RecordPanel
        node={selectedNode}
        allNodes={fullGraph.nodes}
        connections={connections}
        placeById={placeById}
        nearby={nearby}
        altitude={selectedPlace ? altitudeAt(selectedPlace.lat, selectedPlace.lon) : null}
        lens={lens}
        onLens={setLens}
        onSelect={selectByUser}
        onShowConnectionsOnMap={showConnectionsOnMap}
      />
    ) : null;

  const lensCounts: Partial<Record<Lens, number>> = {
    exhibit: visibleNodes.length,
    map: visiblePlaces.length,
  };

  const stage = (() => {
    if (loading) {
      return (
        <div className="grid min-h-[50vh] place-items-center">
          <MandalaLoader />
        </div>
      );
    }
    if (error && !fullGraph) {
      return (
        <div className="grid min-h-[50vh] place-items-center" role="alert">
          <div className="grid max-w-md justify-items-center gap-3 p-8 text-center">
            <p className="text-sm font-medium">{t('errors.loadTitle')}</p>
            <p className="text-xs text-muted-foreground">{messageFor(error)}</p>
            {liveError === 'timeout' || liveError === 'live' ? (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button onClick={retryLive} disabled={liveLoading} variant="outline" size="sm" type="button">
                  {liveLoading ? t('errors.retrying') : t('errors.retry')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      );
    }
    if (!selectedNode || !fullGraph) return null;
    if (lens === 'map') {
      return (
        <MapLens
          places={visiblePlaces}
          unlocated={visibleNodes.length - visiblePlaces.length}
          selectedId={selectedNode.id}
          onSelect={(p) => selectByUser(p.node)}
          linked={linkedPlaces}
          relief={relief}
          followSelection={selectedId != null}
          command={mapCommand}
        />
      );
    }
    return (
      <div className="px-4 pt-4 pb-12 sm:px-6 lg:px-[clamp(1.25rem,3vw,2.75rem)] lg:pt-6">
        <ExhibitView
          node={selectedNode}
          connections={connections}
          onExpand={() => void expandNode(selectedNode)}
          expanding={expanding}
        />
      </div>
    );
  })();

  const fullBleed = lens === 'map';

  return (
    // Below lg the museum is an ordinary scrolling page: boxed to the screen,
    // a phone held sideways left the record a 220px strip. From lg up it is a
    // fixed-height workspace whose rail, stage and panel scroll on their own.
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col bg-background text-foreground lg:h-full lg:overflow-hidden">
      {/* One short announcement per move, instead of re-reading the whole panel. */}
      <p className="sr-only" aria-live="polite">
        {selectedNode ? tl('announce', { label: selectedNode.label, lens: tl(lens), k: index + 1, n: visibleNodes.length }) : ''}
      </p>
      <CollectionNotices
        liveError={liveError}
        liveLoading={liveLoading}
        liveCount={liveGraph ? liveGraph.nodes.length : null}
        unmappedCount={collection.unmapped}
        onRetry={retryLive}
        onDismiss={collection.dismissLiveError}
      />

      {/* No page bar: the title and the collection switch head the collection
          column, and the lens toolbar is the only row above the record. Two
          stacked bars cost ~120px before any content. */}
      <div
        style={{ '--rail-w': `${railW.width}px`, '--panel-w': `${panelW.width}px` } as React.CSSProperties}
        className="relative grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[var(--rail-w)_minmax(0,1fr)] xl:grid-cols-[var(--rail-w)_minmax(0,1fr)_var(--panel-w)]"
      >
        {railColumn ? (
          <ResizeHandle
            edge="start"
            value={railW.width}
            min={240}
            max={520}
            onChange={railW.setWidth}
            onReset={railW.reset}
            label={tx('resizeRail')}
            className="left-[var(--rail-w)]"
          />
        ) : null}
        {wide && panel ? (
          <ResizeHandle
            edge="end"
            value={panelW.width}
            min={280}
            max={640}
            onChange={panelW.setWidth}
            onReset={panelW.reset}
            label={tx('resizePanel')}
            className="right-[var(--panel-w)] translate-x-1/2"
          />
        ) : null}
        {railColumn ? (
          <aside aria-label={tx('browseCollection')} className="min-h-0 border-r border-border">
            {rail}
          </aside>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-col lg:grid lg:grid-rows-[auto_minmax(0,1fr)]">
          <div className="sticky top-16 z-20 flex items-center gap-1.5 border-b border-border bg-background px-3 py-2 sm:gap-2 sm:px-4 lg:static">
            {!railColumn ? <h1 className="sr-only">{t('title')}</h1> : null}
            {!railColumn ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setRailOpen(true)} aria-label={tx('browseCollection')}>
                <IconLayoutSidebarLeftExpand className="size-4" aria-hidden />
                <span className="hidden md:inline">{tx('browseCollection')}</span>
              </Button>
            ) : null}
            <LensTabs lens={lens} onLens={setLens} counts={lensCounts} />
            {tour ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setTour(null)} aria-label={ta('tourEnd')}>
                <IconX className="size-4" aria-hidden />
                <span className="hidden lg:inline">{ta('tourEnd')}</span>
              </Button>
            ) : datedCount > 1 ? (
              <Button type="button" variant="outline" size="sm" onClick={startTour} aria-label={ta('tour')} title={ta('tour')}>
                <IconRoute className="size-4" aria-hidden />
                <span className="hidden lg:inline">{tl('walk')}</span>
              </Button>
            ) : null}

            <div className="ml-auto flex items-center gap-1">
              <Button asChild variant="outline" size="sm" className="mr-1">
                <Link href="/graphview" aria-label={tx('graphView')} title={tx('graphView')}>
                  <HgIcon name="graph" size={16} />
                  <span className="hidden lg:inline">{tx('graphView')}</span>
                </Link>
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-10 lg:size-8" onClick={pager.onPrev} disabled={!pager.onPrev} aria-label={tx('previousAria')}>
                <IconChevronLeft className="size-4" aria-hidden />
              </Button>
              {pager.label ? (
                <span className={cn('hidden min-w-[4.5rem] text-center text-xs tabular-nums sm:inline', tour ? 'font-medium text-primary' : 'text-muted-foreground')}>
                  {pager.label}
                </span>
              ) : null}
              <Button type="button" variant="ghost" size="icon" className="size-10 lg:size-8" onClick={pager.onNext} disabled={!pager.onNext} aria-label={tx('nextAria')}>
                <IconChevronRight className="size-4" aria-hidden />
              </Button>
              <span className="ml-1 hidden sm:inline-flex">
                <KeyboardHelp />
              </span>
            </div>
          </div>

          <div
            ref={stageRef}
            id={LENS_PANEL_ID}
            role="tabpanel"
            aria-labelledby={`museum-lens-${lens}`}
            className={fullBleed && wide ? 'min-h-0 overflow-hidden' : 'min-h-0 lg:overflow-auto'}
          >
            {fullBleed && !wide ? <div className="h-[min(70svh,40rem)] min-h-[20rem]">{stage}</div> : stage}
            {!wide && panel ? <div className="border-t border-border px-4 pt-5 pb-10 sm:px-6">{panel}</div> : null}
          </div>
        </div>

        {wide && panel ? (
          <aside aria-label={selectedNode?.label} className="min-h-0 overflow-auto border-l border-border px-5 py-5">
            {panel}
          </aside>
        ) : null}
      </div>

      {!railColumn ? (
        <Sheet open={railOpen} onOpenChange={setRailOpen}>
          <SheetContent side="left" className="field-scope w-[min(22rem,92vw)] gap-0 bg-background p-0">
            <SheetTitle className="sr-only">{tx('browseCollection')}</SheetTitle>
            {rail}
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}
