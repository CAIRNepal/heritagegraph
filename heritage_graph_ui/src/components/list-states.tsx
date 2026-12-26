'use client';

import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { HgIcon, type HgIconName } from '@/components/hg-icon';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** Placeholder rows for the first load of a list. */
export function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  const t = useTranslations('list');
  return (
    <div role="status" className={cn('divide-y divide-border border border-border bg-card', className)}>
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder rows inside a `TableBody`. */
export function TableSkeleton({ rows = 8, columns }: { rows?: number; columns: number }) {
  return Array.from({ length: rows }, (_, r) => (
    <TableRow key={r} aria-hidden>
      {Array.from({ length: columns }, (_, c) => (
        <TableCell key={c}>
          <Skeleton className={cn('h-4', c === 0 ? 'w-40' : 'w-20')} />
        </TableCell>
      ))}
    </TableRow>
  ));
}

interface ListEmptyProps {
  title: string;
  description?: ReactNode;
  icon?: HgIconName;
  /** Usually the one thing to do next. */
  action?: ReactNode;
  className?: string;
}

export function ListEmpty({ title, description, icon = 'search', action, className }: ListEmptyProps) {
  return (
    <Empty className={cn('border border-border bg-card', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HgIcon name={icon} aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

/** Empty state for a filtered list, with the way out. */
export function ListNoMatches({ onClear, className }: { onClear?: () => void; className?: string }) {
  const t = useTranslations('list');
  return (
    <ListEmpty
      title={t('noMatchesTitle')}
      description={t('noMatchesBody')}
      className={className}
      action={
        onClear ? (
          <Button type="button" variant="outline" onClick={onClear}>
            {t('clearFilters')}
          </Button>
        ) : undefined
      }
    />
  );
}

export function ListError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useTranslations('list');
  return (
    <Alert variant="destructive">
      <AlertTriangle aria-hidden />
      <AlertTitle>{t('errorTitle')}</AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        {onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t('retry')}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
