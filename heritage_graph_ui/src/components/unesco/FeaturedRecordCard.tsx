'use client';

/**
 * One real record, shown the way the graph holds it: the place, what it is
 * connected to, and where the facts come from.
 *
 * This is the front page's picture of the idea. Each connection is a link to
 * that record in the museum, so the card is also the first step into the
 * collection rather than an illustration of it.
 */

import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  IconArrowRight,
  IconBuildingCommunity,
  IconMapPin,
  IconSparkles,
  type TablerIcon,
} from '@tabler/icons-react';

import { ImageAttribution } from '@/app/(site)/heritage-museum/components/ImageAttribution';
import { ProvenanceBadge } from '@/components/records/ProvenanceBadge';
import type { FeaturedRecord } from '@/lib/unesco/featured-record';
import { recordRef } from '@/lib/stories/build-story';
import { cn } from '@/lib/utils';

const RELATION_ICON: Record<string, TablerIcon> = {
  location: IconMapPin,
  dedicatedTo: IconSparkles,
  tradition: IconBuildingCommunity,
};

/** The record's own page; anything without one opens in the museum. */
function recordHref(id: string) {
  const ref = recordRef(id);
  return ref
    ? `/records/${ref.segment}/${ref.pk}`
    : `/heritage-museum?source=demo&node=${encodeURIComponent(id)}`;
}

interface FeaturedRecordCardProps {
  record: FeaturedRecord;
  className?: string;
}

export function FeaturedRecordCard({ record, className }: FeaturedRecordCardProps) {
  const t = useTranslations('unescoEntry.featured');
  const locale = useLocale();
  // In Nepali, lead with the Nepali name when the record has one.
  const name = (n: { label: string; labelNe: string | null }) =>
    locale === 'ne' && n.labelNe ? n.labelNe : n.label;
  const altName = (n: { label: string; labelNe: string | null }) =>
    locale === 'ne' ? (n.labelNe ? n.label : null) : n.labelNe;

  return (
    <article
      aria-labelledby="featured-record-title"
      className={cn(
        'overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-[0_24px_60px_-32px_rgba(0,0,0,0.45)]',
        className,
      )}
    >
      {record.image ? (
        <figure className="m-0">
          <div className="relative aspect-[16/10] w-full bg-muted">
            <Image
              src={record.image.url}
              alt={t('photoAlt', { name: record.label })}
              fill
              sizes="(max-width: 900px) 92vw, 32rem"
              className="object-cover"
            />
          </div>
          {record.image.credit ? (
            <figcaption className="px-5 pt-2 text-[0.7rem] sm:px-6">
              <ImageAttribution credit={record.image.credit} variant="onSurface" />
            </figcaption>
          ) : null}
        </figure>
      ) : null}

      <div className="p-5 sm:p-6">
        <p className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">
          {t('eyebrow')}
        </p>
        <h3 id="featured-record-title" className="mt-2 font-serif text-2xl leading-tight">
          {name(record)}
        </h3>
        {altName(record) ? (
          <p className="mt-0.5 text-sm text-muted-foreground">{altName(record)}</p>
        ) : null}
        {record.description ? (
          <p className="mt-2 text-sm text-muted-foreground">{record.description}</p>
        ) : null}
        {/* Say who stands behind it before showing what it says. */}
        {record.tier ? <ProvenanceBadge tier={record.tier} className="mt-3" /> : null}

        <ul className="mt-5 flex flex-col divide-y divide-border border-y border-border">
          {record.links.map((link) => {
            const Icon = RELATION_ICON[link.relation] ?? IconArrowRight;
            return (
              <li key={`${link.relation}-${link.id}`}>
                <Link
                  href={recordHref(link.id)}
                  className="group flex items-center gap-3 py-2.5 text-sm transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="w-28 shrink-0 text-muted-foreground">
                    {t(`rel.${link.relation}`)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{name(link)}</span>
                  <IconArrowRight
                    className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>

        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">{t('source')}</span> {record.citation}
        </p>

        <Link
          href={recordHref(record.id)}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t('open')}
          <IconArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
