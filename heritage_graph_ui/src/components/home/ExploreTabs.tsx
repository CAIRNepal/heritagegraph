'use client';

/**
 * "Find it, follow it, check it": the three things a reader does with the
 * graph, each shown as the real thing — an actual search result, an actual
 * record's links, an actual citation — rather than described.
 *
 * The three choices are tabs (one picture at a time), set out as cards so they
 * read as a short list even before anyone clicks.
 */

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { IconArrowDown, IconSearch } from '@tabler/icons-react';

import { ImageAttribution } from '@/app/(site)/heritage-museum/components/ImageAttribution';
import { ProvenanceBadge } from '@/components/records/ProvenanceBadge';
import { ScreenCard, Spread, SpreadText } from '@/components/page-pattern';
import type { CorpusHit, FeaturedRecord } from '@/lib/unesco/featured-record';
import { recordRef } from '@/lib/stories/build-story';
import { cn } from '@/lib/utils';

const TABS = ['find', 'follow', 'check'] as const;
type Tab = (typeof TABS)[number];

/** The record's own page; anything without one opens in the museum. */
function recordHref(id: string) {
  const ref = recordRef(id);
  return ref
    ? `/records/${ref.segment}/${ref.pk}`
    : `/heritage-museum?source=demo&node=${encodeURIComponent(id)}`;
}

interface ExploreTabsProps {
  featured: FeaturedRecord;
  searchTerm: string;
  hits: CorpusHit[];
}

export function ExploreTabs({ featured, searchTerm, hits }: ExploreTabsProps) {
  const t = useTranslations('home.explore');
  const tType = useTranslations('home.types');
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>('find');

  const name = (n: { label: string; labelNe: string | null }) =>
    locale === 'ne' && n.labelNe ? n.labelNe : n.label;
  const typeName = (nodeType: string) => (tType.has(nodeType) ? tType(nodeType) : nodeType);

  const pictures: Record<Tab, React.ReactNode> = {
    find: (
      <ScreenCard label={t('find.caption')}>
        <div className="border-b border-border p-4">
          <div className="flex h-10 items-center gap-2 rounded-full border border-border bg-background px-4 text-sm">
            <IconSearch className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{searchTerm}</span>
          </div>
        </div>
        <ul className="divide-y divide-border">
          {hits.map((hit) => (
            <li key={hit.id}>
              <Link
                href={recordHref(hit.id)}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {hit.imageUrl ? (
                    <Image src={hit.imageUrl} alt="" fill sizes="44px" className="object-cover" />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{name(hit)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {typeName(hit.nodeType)}
                    {hit.description ? ` · ${hit.description}` : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </ScreenCard>
    ),
    follow: (
      <ScreenCard label={t('follow.caption')}>
        <ol className="flex flex-col items-stretch gap-0 p-5">
          <li className="rounded-xl border border-primary/40 bg-primary/5 px-4 py-3">
            <span className="block text-xs text-muted-foreground">{typeName('ArchitecturalStructure')}</span>
            <span className="font-serif text-lg">{name(featured)}</span>
          </li>
          {featured.links.map((link) => (
            <li key={`${link.relation}-${link.id}`} className="flex flex-col items-center">
              <span className="flex items-center gap-1.5 py-2 text-xs text-muted-foreground">
                <IconArrowDown className="size-3.5" aria-hidden="true" />
                {t(`follow.rel.${link.relation}`)}
              </span>
              <Link
                href={recordHref(link.id)}
                className="w-full rounded-xl border border-border bg-background px-4 py-3 transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="block text-xs text-muted-foreground">{typeName(link.nodeType)}</span>
                <span className="font-medium">{name(link)}</span>
              </Link>
            </li>
          ))}
        </ol>
      </ScreenCard>
    ),
    check: (
      <ScreenCard label={t('check.caption')}>
        <dl className="divide-y divide-border text-sm">
          <div className="px-5 py-4">
            <dt className="text-xs text-muted-foreground">{t('check.record')}</dt>
            <dd className="mt-1 font-medium">{name(featured)}</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-xs text-muted-foreground">{t('check.source')}</dt>
            <dd className="mt-1 leading-relaxed">{featured.citation}</dd>
          </div>
          {featured.image?.credit ? (
            <div className="px-5 py-4">
              <dt className="text-xs text-muted-foreground">{t('check.photo')}</dt>
              <dd className="mt-1">
                <ImageAttribution credit={featured.image.credit} variant="onSurface" />
              </dd>
            </div>
          ) : null}
          <div className="px-5 py-4">
            <dt className="text-xs text-muted-foreground">{t('check.status')}</dt>
            <dd className="mt-1.5">
              {featured.tier ? <ProvenanceBadge tier={featured.tier} /> : null}
            </dd>
          </div>
        </dl>
      </ScreenCard>
    ),
  };

  return (
    <Spread
      reverse
      labelledBy="explore-heading"
      textSurface="plain"
      pictureSurface="grid"
      text={
        <SpreadText title={t('title')} titleId="explore-heading" lede={t('lede')}>
          <div role="tablist" aria-label={t('title')} className="flex flex-col gap-3">
            {TABS.map((key) => {
              const selected = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`explore-tab-${key}`}
                  aria-selected={selected}
                  aria-controls="explore-panel"
                  onClick={() => setTab(key)}
                  className={cn(
                    'rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    selected
                      ? 'border-primary/60 border-l-4 bg-primary/5'
                      : 'border-border bg-card hover:border-primary/30',
                  )}
                >
                  <span className="block font-medium">{t(`${key}.title`)}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {t(`${key}.body`)}
                  </span>
                </button>
              );
            })}
          </div>
        </SpreadText>
      }
      picture={
        <div id="explore-panel" role="tabpanel" aria-labelledby={`explore-tab-${tab}`}>
          {pictures[tab]}
        </div>
      }
    />
  );
}
