'use client';

/**
 * The record page: the one public, citable page for a record. The museum,
 * search results, stories and the front page all link here.
 *
 * In order (UX review §3.6):
 *  1. What it is — kind, name, Nepali name, one line, who stands behind it,
 *     and the three things a reader does next: cite, suggest a correction,
 *     share. The photograph sits beside it with its credit underneath.
 *  2. Facts — only those the record has; nothing is shown as "not recorded".
 *  3. Connected records — grouped by how they are connected (this absorbs the
 *     old story walk, which showed the same links on a second URL).
 *  4. Sources — numbered, the record's own and the photograph's.
 *  5. For researchers — identifiers and classes, collapsed.
 *
 * When the live graph is unreachable the frozen sample stands in, and a
 * banner says so.
 */

import Image from 'next/image';
import Link from 'next/link';
import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { IconArrowRight, IconMapPin, IconPencil, IconQuote, IconShare } from '@tabler/icons-react';
import { toast } from 'sonner';

import { ImageAttribution } from '@/app/(site)/heritage-museum/components/ImageAttribution';
import { CiteEntityDialog } from '@/components/knowledge/cite-entity-dialog';
import { ConfidenceChip } from '@/components/records/ConfidenceChip';
import { ProvenanceBadge } from '@/components/records/ProvenanceBadge';
import { RecordCard } from '@/components/records/RecordCard';
import { SampleBanner } from '@/components/records/SampleBanner';
import { StateView } from '@/components/state-view';
import { Button } from '@/components/ui/button';
import { useStoryGraph } from '@/hooks/use-story-graph';
import { provenanceTier, wikidataIdIn } from '@/lib/heritage-museum/provenance-tier';
import { nodeTypeOf, useRecordTypeLabel } from '@/lib/record-types';
import { buildStory, findRecordId, recordHref, type StoryLink } from '@/lib/stories/build-story';
import { wideColumn } from '@/lib/design';

interface RecordClientProps {
  segment: string;
  pk: string;
}

/** Wikimedia `thumb.` URLs are served from `upload.`, the host next/image allows. */
function servable(url: string): string {
  const m = url.match(/^https:\/\/thumb\.wikimedia\.org\/(wikipedia\/commons\/thumb\/.+?)\/\d+px-(.+)$/);
  return m ? `https://upload.wikimedia.org/${m[1]}/1280px-${m[2]}` : url;
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="font-serif text-2xl leading-tight sm:text-3xl">
      {children}
    </h2>
  );
}

export function RecordClient({ segment, pk }: RecordClientProps) {
  const t = useTranslations('record');
  const tStates = useTranslations('states');
  const locale = useLocale();
  const typeLabel = useRecordTypeLabel();
  const { index, loading, error, source } = useStoryGraph();

  const story = useMemo(() => {
    if (!index) return null;
    const id = findRecordId(index, segment, pk);
    return id ? buildStory(index, id, 50) : null;
  }, [index, segment, pk]);

  if (loading) return <StateView kind="loading" size="page" />;
  if (error) {
    return (
      <StateView
        kind="error"
        size="page"
        action={{ label: tStates('tryAgain'), onClick: () => window.location.reload() }}
        secondaryAction={{ label: tStates('liveDown.action'), href: '/heritage-museum' }}
      />
    );
  }
  if (!story) {
    return (
      <StateView
        kind="not-found"
        size="page"
        action={{ label: tStates('pageNotFound.explore'), href: '/heritage-museum' }}
      />
    );
  }

  const { focus, stops } = story;
  const node = focus.node;
  const nodeType = nodeTypeOf(node.types);
  const kindWord = typeLabel(nodeType);
  const src = node.recordSource ?? null;
  const tier = provenanceTier(src);
  const citationLines = (src?.citation ?? '').split('\n').filter(Boolean);
  const qid = wikidataIdIn(src?.citation);
  const imported = tier === 'imported';

  const ne = locale === 'ne';
  const name = ne && focus.labelNe ? focus.labelNe : focus.label;
  const otherName = ne ? (focus.labelNe ? focus.label : null) : focus.labelNe;

  // Connected records, grouped by how they connect, in the grammar's order.
  const groups = new Map<string, StoryLink[]>();
  for (const stop of stops) {
    for (const link of stop.links) {
      const list = groups.get(link.phrase) ?? groups.set(link.phrase, []).get(link.phrase)!;
      if (!list.some((l) => l.record.id === link.record.id)) list.push(link);
    }
  }

  const hasCoords = node.lat != null && node.long != null && node.coordinateSource !== 'inherited';
  const facts: { label: string; value: React.ReactNode }[] = [];
  facts.push({ label: t('facts.kind'), value: kindWord });
  if (otherName) facts.push({ label: ne ? t('facts.englishName') : t('facts.nepaliName'), value: otherName });
  if (node.inceptionYear) facts.push({ label: t('facts.dated'), value: node.inceptionYear });
  if (hasCoords) {
    facts.push({
      label: t('facts.where'),
      value: (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-xs">
            {Number(node.lat).toFixed(4)}, {Number(node.long).toFixed(4)}
          </span>
          <Link
            href={`/heritage-museum?source=${source === 'demo' ? 'demo' : 'live'}&node=${encodeURIComponent(node.id)}&lens=map`}
            className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
          >
            <IconMapPin className="size-4" aria-hidden="true" />
            {t('facts.showOnMap')}
          </Link>
        </span>
      ),
    });
  }

  const share = async () => {
    const url = window.location.href.split('#')[0];
    try {
      if (navigator.share) await navigator.share({ title: focus.label, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success(t('linkCopied'));
      }
    } catch {
      /* the visitor closed the share sheet */
    }
  };

  const photoCredit = focus.imageCredit;
  const sourceCount = (src ? 1 : 0) + (photoCredit ? 1 : 0);

  return (
    <div className="-mx-4 -my-4 flex flex-col pb-16 md:-mx-6">
      {source === 'demo' ? (
        <div className={`${wideColumn} pt-4`}>
          <SampleBanner />
        </div>
      ) : null}

      {/* ── 1. What it is ── */}
      <section aria-labelledby="record-title" className="border-b border-border">
        <div className={`${wideColumn} grid gap-8 py-10 md:py-14 @4xl/main:grid-cols-12 @4xl/main:gap-12`}>
          <div className="@4xl/main:col-span-7">
            <p className="text-sm text-muted-foreground">{kindWord}</p>
            <h1
              id="record-title"
              className="mt-2 font-serif text-4xl leading-[1.05] tracking-[-0.015em] text-balance md:text-5xl"
            >
              {name}
            </h1>
            {otherName ? (
              <p lang={ne ? 'en' : 'ne'} className="mt-2 text-xl text-muted-foreground">
                {otherName}
              </p>
            ) : null}
            {focus.comment ? <p className="mt-4 max-w-[60ch] text-lg leading-relaxed">{focus.comment}</p> : null}
            {tier ? <ProvenanceBadge tier={tier} className="mt-5" /> : null}

            <div className="mt-7 flex flex-wrap gap-3">
              <CiteEntityDialog
                title={focus.label}
                typeLabel={kindWord}
                id={`${segment}-${pk}`}
                licenseLabel={imported ? 'CC0 1.0 (Wikidata)' : undefined}
                licenseUrl={imported ? 'https://creativecommons.org/publicdomain/zero/1.0/' : undefined}
                trigger={
                  <Button>
                    <IconQuote className="size-4" aria-hidden="true" />
                    {t('cite')}
                  </Button>
                }
              />
              <Button asChild variant="outline">
                <Link href="/contribute/improve">
                  <IconPencil className="size-4" aria-hidden="true" />
                  {t('suggest')}
                </Link>
              </Button>
              <Button variant="ghost" onClick={share}>
                <IconShare className="size-4" aria-hidden="true" />
                {t('share')}
              </Button>
            </div>
          </div>

          {focus.imageUrl ? (
            <figure className="m-0 @4xl/main:col-span-5">
              <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted shadow-[0_24px_60px_-32px_rgba(0,0,0,0.35)]">
                <Image
                  src={servable(focus.imageUrl)}
                  alt={t('photoAlt', { name: focus.label })}
                  fill
                  priority
                  sizes="(max-width: 900px) 92vw, 36rem"
                  className="object-cover"
                />
              </div>
              {photoCredit ? (
                <figcaption className="mt-2 text-xs">
                  <ImageAttribution credit={photoCredit} variant="onSurface" />
                </figcaption>
              ) : null}
            </figure>
          ) : null}
        </div>
      </section>

      <div className={`${wideColumn} grid gap-12 pt-12 @4xl/main:grid-cols-12 @4xl/main:gap-12`}>
        <div className="flex flex-col gap-12 @4xl/main:col-span-7">
          {/* ── 2. Facts ── */}
          <section aria-labelledby="facts-heading">
            <SectionTitle id="facts-heading">{t('facts.title')}</SectionTitle>
            <dl className="mt-5 divide-y divide-border border-y border-border">
              {facts.map((f) => (
                <div key={f.label} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
                  <dt className="text-sm text-muted-foreground">{f.label}</dt>
                  <dd className="text-sm">{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ── 3. Connected records ── */}
          <section id="threads" aria-labelledby="connected-heading" className="scroll-mt-20">
            <SectionTitle id="connected-heading">{t('connected.title')}</SectionTitle>
            {groups.size === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">{t('connected.none')}</p>
            ) : (
              <div className="mt-5 flex flex-col gap-6">
                {[...groups.entries()].map(([phrase, links]) => (
                  <div key={phrase}>
                    <h3 className="text-sm font-semibold">
                      <span className="text-muted-foreground">{focus.label} </span>
                      {phrase}
                    </h3>
                    <ul className="mt-2 grid gap-1 @2xl/main:grid-cols-2">
                      {links.map((link) => (
                        <li key={link.record.id}>
                          <RecordCard
                            record={{
                              href: recordHref(link.record),
                              label: link.record.label,
                              labelNe: link.record.labelNe,
                              nodeType: nodeTypeOf(link.record.node.types),
                              imageUrl: link.record.imageUrl,
                            }}
                            meta={<ConfidenceChip confidence={link.provenance?.confidence} />}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-12 @4xl/main:col-span-5">
          {/* ── 4. Sources ── */}
          <section aria-labelledby="sources-heading">
            <SectionTitle id="sources-heading">{t('sources.title')}</SectionTitle>
            {sourceCount === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">{t('sources.none')}</p>
            ) : (
              <ol className="mt-5 flex flex-col gap-4 text-sm">
                {src ? (
                  <li className="flex gap-3">
                    <span className="font-mono text-xs text-muted-foreground">[1]</span>
                    <div className="min-w-0">
                      <p className="font-medium">{src.name ?? t('sources.recordSource')}</p>
                      {citationLines.map((line) => (
                        <p key={line} className="mt-0.5 break-words text-muted-foreground">
                          {line}
                        </p>
                      ))}
                      {qid ? (
                        <a
                          href={`https://www.wikidata.org/wiki/${qid}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-block text-primary underline-offset-4 hover:underline"
                        >
                          Wikidata {qid} ↗
                        </a>
                      ) : null}
                    </div>
                  </li>
                ) : null}
                {photoCredit ? (
                  <li className="flex gap-3">
                    <span className="font-mono text-xs text-muted-foreground">[{src ? 2 : 1}]</span>
                    <div className="min-w-0">
                      <p className="font-medium">{t('sources.photo')}</p>
                      <ImageAttribution credit={photoCredit} variant="onSurface" />
                    </div>
                  </li>
                ) : null}
              </ol>
            )}
            <Link
              href="/contribute/improve"
              className="mt-5 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
            >
              {t('sources.addSource')}
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </section>

          {/* ── 5. For researchers ── */}
          <section aria-labelledby="researchers-heading">
            <details className="group rounded-2xl border border-border bg-card p-5">
              <summary className="cursor-pointer list-none font-medium marker:hidden">
                <span id="researchers-heading">{t('researchers.title')}</span>
                <span className="ml-2 text-sm text-muted-foreground group-open:hidden">
                  {t('researchers.hint')}
                </span>
              </summary>
              <dl className="mt-4 flex flex-col gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">{t('researchers.iri')}</dt>
                  <dd className="mt-0.5 break-all font-mono text-xs">{node.id}</dd>
                </div>
                {node.types.length ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('researchers.classes')}</dt>
                    <dd className="mt-0.5 flex flex-col gap-0.5 break-all font-mono text-xs">
                      {node.types.map((ty) => (
                        <span key={ty}>{ty}</span>
                      ))}
                    </dd>
                  </div>
                ) : null}
                {qid ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('researchers.wikidata')}</dt>
                    <dd className="mt-0.5 font-mono text-xs">{qid}</dd>
                  </div>
                ) : null}
              </dl>
              <Link href="/methods" className="mt-4 inline-block text-sm text-primary underline-offset-4 hover:underline">
                {t('researchers.methods')} →
              </Link>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
