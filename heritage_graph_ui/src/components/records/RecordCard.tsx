'use client';

/**
 * One card for every list of records: a thumbnail (or the kind's glyph when
 * there is no photograph), the name, the Nepali name, the kind in plain words,
 * and optionally where the content came from. The whole card is one link.
 */

import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';

import { NodeGlyph } from '@/app/(site)/heritage-museum/node-icons';
import { ProvenanceBadge } from '@/components/records/ProvenanceBadge';
import type { ProvenanceTier } from '@/lib/heritage-museum/provenance-tier';
import { useRecordTypeLabel } from '@/lib/record-types';
import { cn } from '@/lib/utils';

export interface RecordCardData {
  href: string;
  label: string;
  labelNe?: string | null;
  nodeType: string | null;
  imageUrl?: string | null;
  tier?: ProvenanceTier | null;
}

interface RecordCardProps {
  record: RecordCardData;
  /** Extra line under the kind, e.g. the relation's confidence. */
  meta?: ReactNode;
  className?: string;
}

function servable(url: string): string {
  const m = url.match(/^https:\/\/thumb\.wikimedia\.org\/(wikipedia\/commons\/thumb\/.+?)\/\d+px-(.+)$/);
  return m ? `https://upload.wikimedia.org/${m[1]}/320px-${m[2]}` : url;
}

export function RecordCard({ record, meta, className }: RecordCardProps) {
  const locale = useLocale();
  const typeLabel = useRecordTypeLabel();
  const ne = locale === 'ne';
  const title = ne && record.labelNe ? record.labelNe : record.label;
  const second = ne ? (record.labelNe ? record.label : null) : record.labelNe;

  return (
    <Link
      href={record.href}
      className={cn(
        'flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        className,
      )}
    >
      <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {record.imageUrl ? (
          <Image src={servable(record.imageUrl)} alt="" fill sizes="56px" className="object-cover" />
        ) : (
          <NodeGlyph nodeType={record.nodeType ?? ''} size={22} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{title}</span>
        {second ? (
          <span lang={ne ? 'en' : 'ne'} className="block truncate text-sm text-muted-foreground">
            {second}
          </span>
        ) : null}
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {typeLabel(record.nodeType)}
          {meta}
          {record.tier ? <ProvenanceBadge tier={record.tier} className="sm:hidden" /> : null}
        </span>
      </span>
      {record.tier ? <ProvenanceBadge tier={record.tier} className="hidden shrink-0 sm:inline-flex" /> : null}
    </Link>
  );
}
