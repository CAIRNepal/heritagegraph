'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  IconBook2,
  IconExternalLink,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconShieldCheck,
  IconSparkles,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { EntityRecordPanel } from '@/components/records/EntityRecordPanel';
import { isEquirectangular } from '@/lib/heritage-museum/panorama-support';
import { isCuratedResourceIri, resourceIriToDetailHref } from '@/lib/provenance';
import { provenanceTier } from '@/lib/heritage-museum/provenance-tier';
import { recordRef } from '@/lib/stories/build-story';
import { unescoStatementForLabel } from '@/lib/unesco/status';
import { cn } from '@/lib/utils';

import { NODE_TYPE_CONFIG, type GraphNode } from '../../heritage-data';
import { NodeGlyph } from '../../node-icons';
import { useNarration } from '../../utils/useStoryPlayback';
import { ImageAttribution } from '../ImageAttribution';
import type { MuseumDataSource } from '../museum-types';
import { heroImageOf, placeOf, sizedImage, useExhibitWords, yearOf, type Connection } from './exhibit-utils';

// three.js; loaded only when someone opens a panorama.
const PanoramaViewer = dynamic(() => import('../xr/PanoramaViewer').then((m) => m.PanoramaViewer), { ssr: false });

interface ExhibitViewProps {
  node: GraphNode;
  connections: Connection[];
  dataSource: MuseumDataSource;
  /** Live data only: pull this record's neighbours from the knowledge graph. */
  onExpand?: () => void;
  expanding?: boolean;
}

/**
 * One record, presented like an object in a gallery: the whole photograph
 * (never cropped, nothing printed over it), then a label — name, kind, date,
 * place, why it matters — then what can be verified, then the story.
 */
export function ExhibitView({ node, connections, dataSource, onExpand, expanding }: ExhibitViewProps) {
  const t = useTranslations('heritageMuseum');
  const tx = useTranslations('heritageMuseum.exhibit');
  const tp = useTranslations('heritageMuseum.panel');
  const tGloss = useTranslations('entityRecord.typeGloss');
  const tUnesco = useTranslations('unescoEntry');
  const tr = useTranslations('heritageMuseum.record');
  const words = useExhibitWords();
  const cfg = NODE_TYPE_CONFIG[node.nodeType];
  const image = heroImageOf(node);
  const credit = image ? node.imageCredits?.[image] : undefined;
  const year = yearOf(node);
  const place = placeOf(connections);
  const unesco = unescoStatementForLabel(node.label);
  const detailHref = resourceIriToDetailHref(node.id);
  const ref = isCuratedResourceIri(node.id) ? recordRef(node.id) : null;
  const storyHref = ref && connections.length >= 2 ? `/stories/${ref.segment}/${ref.pk}` : null;
  // What the record rests on, not merely which graph it came from: most live
  // records are Wikidata imports, and "reviewed" would overstate them.
  const tier = isCuratedResourceIri(node.id) ? provenanceTier(node.recordSource) : null;
  const lede = node.significance || (node.description !== node.storyText ? node.description : '');

  // 0: ~1280px version, 1: original upload, 2: no photograph.
  const [imgStage, setImgStage] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const imgFailed = imgStage >= 2;
  const displaySrc = image ? (imgStage === 0 ? sizedImage(image, 1280) : image) : undefined;
  const [panoramic, setPanoramic] = useState(false);
  const [showPanorama, setShowPanorama] = useState(false);
  const narration = useNarration(node.storyText ?? '');
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    setImgStage(0);
    setImgLoaded(false);
    setPanoramic(false);
    setShowPanorama(false);
    narration.stop();
    // narration.stop is stable per hook instance; run on record change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id]);

  const more = [
    [tp('history'), node.history],
    [tp('culturalRole'), node.culturalRole],
    [tp('architecture'), node.architecture],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <article className="grid gap-0" aria-labelledby="exhibit-title">
      <figure className="m-0 overflow-hidden border border-border bg-card">
        {image && !imgFailed ? (
          // Holds its height while the photograph loads, so the label below
          // does not jump up and then down again.
          <div className={cn('flex w-full items-center justify-center bg-muted', !imgLoaded && 'min-h-[45vh]')}>
            {/* Whole photograph at its own proportions, scaled to fit. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={displaySrc}
              src={displaySrc}
              alt={tx('photoAlt', { name: node.label })}
              className={cn('block h-auto max-h-[72vh] w-auto max-w-full object-contain transition-opacity duration-300 motion-reduce:transition-none', imgLoaded ? 'opacity-100' : 'opacity-0')}
              onLoad={(e) => {
                setImgLoaded(true);
                setPanoramic(isEquirectangular(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight));
              }}
              onError={() => setImgStage((s) => s + 1)}
            />
          </div>
        ) : (
          <div className="flex aspect-[3/2] max-h-[50vh] w-full flex-col items-center justify-center gap-2 bg-muted text-[13px] text-muted-foreground">
            <span className="grid size-11 place-items-center rounded-full" style={{ background: cfg?.color }}>
              <NodeGlyph nodeType={node.nodeType} size={22} color="var(--node-glyph)" />
            </span>
            {tx('noPhoto')}
          </div>
        )}
        {credit && !imgFailed ? (
          <figcaption className="border-t border-border px-3.5 py-2">
            <ImageAttribution credit={credit} variant="onSurface" className="text-[11.5px]" />
          </figcaption>
        ) : null}
      </figure>

      <div className="grid max-w-[46rem] gap-2 pt-5">
        <h2 id="exhibit-title" className="font-serif text-[clamp(1.9rem,4vw,2.75rem)] leading-[1.05] tracking-[-0.01em] text-foreground">
          {node.label}
        </h2>
        {node.labelNe ? (
          <p lang="ne" className="font-devanagari text-lg text-foreground">
            {node.labelNe}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-sm text-muted-foreground">
          {/* The kind's plain-language gloss is its tooltip, not a line of its own. */}
          <span className="inline-flex cursor-help items-center gap-1.5 font-medium text-foreground" title={tGloss(node.nodeType)}>
            <span className="size-[9px] rounded-full" style={{ background: cfg?.color }} aria-hidden />
            {cfg?.label}
          </span>
          {year != null ? <span>{words.year(year)}</span> : null}
          {place ? <span>{place.label}</span> : null}
          {node.religion ? <span>{node.religion}</span> : null}
          {node.dynasty ? <span>{tp('dynasty', { name: node.dynasty })}</span> : null}
        </div>
        {/* From ground truth, never node.unescoStatus (see lib/unesco/status). */}
        {unesco ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-primary">
            <span className="size-2 rounded-full bg-primary" aria-hidden />
            {unesco.kind === 'monumentZone'
              ? tUnesco('statusMonumentZone', { year: unesco.year })
              : tUnesco('statusProperty', { year: unesco.year })}
          </p>
        ) : null}
        {tier ? (
          <p className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            {tier === 'reviewed' ? <IconShieldCheck className="size-3.5" aria-hidden /> : null}
            {tp(`tier.${tier}`)}
          </p>
        ) : null}
        {lede ? <p className="font-serif text-lg leading-normal text-foreground">{lede}</p> : null}

        <div className="flex flex-wrap gap-2 pt-2">
          {storyHref ? (
            <Button asChild size="sm">
              <Link href={storyHref}>
                <IconBook2 className="size-3.5" aria-hidden />
                {tr('readStory')}
              </Link>
            </Button>
          ) : null}
          {narration.supported && node.storyText?.trim() ? (
            narration.state === 'idle' ? (
              <Button type="button" variant="outline" size="sm" onClick={narration.play} title={t('media.narrate')}>
                <IconPlayerPlay className="size-3.5" aria-hidden />
                {t('media.narrateShort')}
              </Button>
            ) : (
              <span className="inline-flex gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={narration.state === 'playing' ? narration.pause : narration.resume}
                  aria-label={narration.state === 'playing' ? tx('pauseNarration') : tx('resumeNarration')}
                >
                  {narration.state === 'playing' ? <IconPlayerPause className="size-3.5" aria-hidden /> : <IconPlayerPlay className="size-3.5" aria-hidden />}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={narration.stop} aria-label={t('media.stop')}>
                  <IconPlayerStop className="size-3.5" aria-hidden />
                </Button>
              </span>
            )
          ) : null}
          {image && panoramic && !imgFailed ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowPanorama(true)}>
              <IconSparkles className="size-3.5" aria-hidden />
              {t('xr.panoramaOpen')}
            </Button>
          ) : null}
          {detailHref ? (
            <Button asChild variant="outline" size="sm">
              <Link href={detailHref}>
                <IconExternalLink className="size-3.5" aria-hidden />
                {tp('openRecord')}
              </Link>
            </Button>
          ) : null}
          {onExpand ? (
            <Button type="button" variant="outline" size="sm" onClick={onExpand} disabled={expanding} title={t('expand.title')}>
              <IconPlus className="size-3.5" aria-hidden />
              {expanding ? t('expand.loading') : t('expand.action')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* What can be checked comes before what cannot: the sourced description
          and facts for records that have them (entity-records.json). */}
      <div className="max-w-[46rem] pt-6">
        <EntityRecordPanel nodeId={node.id} />
      </div>

      {/* A heading over "no narrative recorded" is an empty room: leave it out. */}
      {node.storyText?.trim() ? (
        <section className="grid max-w-[46rem] gap-2.5 pt-6" aria-labelledby="exhibit-story">
          <h3 id="exhibit-story" className="font-serif text-xl text-foreground">
            {tp('story')}
          </h3>
          {dataSource === 'demo' ? (
            <p className="justify-self-start bg-warning-soft px-2.5 py-0.5 text-xs text-warning-on-soft">{tp('sampleNarrative')}</p>
          ) : null}
          <p className="text-base leading-[1.75] whitespace-pre-line text-foreground">{node.storyText}</p>
        </section>
      ) : null}

      {node.keyFacts?.length ? (
        <section className="grid max-w-[46rem] gap-2.5 pt-6" aria-labelledby="exhibit-facts">
          <h3 id="exhibit-facts" className="font-serif text-xl text-foreground">
            {tp('keyFacts')}
          </h3>
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm">
            {node.keyFacts.map((f, i) => (
              <div key={i} className="contents">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="m-0 text-foreground">{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {more.length || node.rituals?.length ? (
        <details className="group max-w-[46rem] pt-6">
          <summary className="cursor-pointer text-sm font-medium text-primary">{tx('moreAbout', { name: node.label })}</summary>
          <div className="grid gap-4 pt-3 text-sm leading-relaxed text-foreground">
            {more.map(([h, v]) => (
              <div key={h} className="grid gap-1">
                <h4 className="text-sm font-semibold text-foreground">{h}</h4>
                <p>{v}</p>
              </div>
            ))}
            {node.rituals?.length ? (
              <div className="grid gap-1">
                <h4 className="text-sm font-semibold text-foreground">{tp('rituals')}</h4>
                <ul className="list-disc pl-5">
                  {node.rituals.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {/* Identifiers are for citing and reusing the record, not for reading it: closed by default. */}
      <details className="max-w-[46rem] pt-6 pb-2">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">{tx('record')}</summary>
        <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5 pt-3 text-[13px]">
          <dt className="text-muted-foreground">ID</dt>
          <dd className="m-0 font-mono text-xs break-all text-foreground">{node.id}</dd>
          <dt className="text-muted-foreground">{tp('hgClass')}</dt>
          <dd className="m-0 font-mono text-xs text-foreground">hg:{node.nodeType}</dd>
          <dt className="text-muted-foreground">CIDOC-CRM</dt>
          <dd className="m-0 font-mono text-xs break-all text-foreground">{node.cidocMapping}</dd>
        </dl>
      </details>

      {showPanorama && image ? (
        <PanoramaViewer imageUrl={image} node={node} reducedMotion={reducedMotion} onClose={() => setShowPanorama(false)} />
      ) : null}
    </article>
  );
}
