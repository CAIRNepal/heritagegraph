'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { IconDownload, IconInfoCircle, IconLoader2, IconTopologyStar3 } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { DatasetMeta } from '@/lib/provenance';

import { MuseumMethodsPanel } from '../MuseumMethodsPanel';

interface RailControlsProps {
  liveLoading: boolean;
  liveApiBase: string | null;
  datasetMeta: DatasetMeta | null;
  onExportJson?: () => void;
  /** Also print what the showing collection is; the page bar prints it itself. */
  showSummary?: boolean;
  /** A heading to print above the collection line, with the source links beside it on one line. */
  title?: ReactNode;
  className?: string;
}

/** Which collection this is (the live, reviewed graph) and where its sources are. */
export function RailControls({
  liveLoading,
  liveApiBase,
  datasetMeta,
  onExportJson,
  showSummary = false,
  title,
  className,
}: RailControlsProps) {
  const t = useTranslations('heritageMuseum');
  const [copied, setCopied] = useState(false);

  const links = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {liveLoading ? (
        <span className="inline-flex items-center gap-1" role="status">
          <IconLoader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
          {t('dataSource.loading')}
        </span>
      ) : null}
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="link" className="h-auto gap-1 p-0 text-xs text-muted-foreground hover:text-foreground" aria-label={t('methods.title')}>
            <IconInfoCircle className="size-3.5" aria-hidden />
            {t('methods.buttonLabel')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={8} className="field-scope w-[min(34rem,92vw)] p-0">
          <MuseumMethodsPanel
            liveApiBase={liveApiBase}
            datasetMeta={datasetMeta}
            onCopyCitation={() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }}
          />
          {copied ? <p className="px-4 pb-3 text-[11px] text-primary">{t('methods.citationCopied')}</p> : null}
        </PopoverContent>
      </Popover>
      {onExportJson ? (
        <Button type="button" variant="link" className="h-auto gap-1 p-0 text-xs text-muted-foreground hover:text-foreground" onClick={onExportJson} aria-label={t('export.jsonAria')}>
          <IconDownload className="size-3.5" aria-hidden />
          {t('export.json')}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className={cn('grid gap-2 text-xs text-muted-foreground', className)}>
      {title ? (
        <div className="flex items-center justify-between gap-3">
          {title}
          {links}
        </div>
      ) : null}
      {/* Which collection is showing is the first thing a reader must know. */}
      <p className="inline-flex min-h-8 items-center gap-1.5 border border-border bg-card px-3 py-1 text-[12.5px] font-medium text-foreground">
        <IconTopologyStar3 className="size-3.5" aria-hidden />
        {t('dataSource.live')}
      </p>
      {showSummary ? <p className="leading-snug">{t('exhibit.liveSourceLine')}</p> : null}
      {title ? null : links}
    </div>
  );
}
