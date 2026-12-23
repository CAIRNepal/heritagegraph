'use client';

import { ArrowLeft, ArrowRight, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { pageWindow } from '@/lib/page-window';
import { cn } from '@/lib/utils';
import { useFormat } from '@/hooks/use-format';

interface ListPagerProps {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Total rows across all pages; with `pageSize`, shows "11–20 of 143". */
  total?: number;
  pageSize?: number;
  /** Disable every control, e.g. while the next page loads. */
  busy?: boolean;
  className?: string;
}

/*
 * One hairline-ruled strip of square cells, the same 44px control the site
 * bar uses. The current page is the only filled cell (crimson acts); the
 * rest are quiet until hovered. On narrow screens the numbers give way to a
 * "3 / 12" readout so the strip never wraps.
 */
const cell =
  'inline-flex h-11 min-w-11 items-center justify-center px-3 text-sm tabular-nums transition-colors focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

const idle = 'text-foreground hover:bg-muted';
const off = 'cursor-not-allowed text-muted-foreground/50';

export function ListPager({ page, pages, onPage, total, pageSize, busy = false, className }: ListPagerProps) {
  const t = useTranslations('pager');
  const { number } = useFormat();
  if (pages <= 1) return null;

  const canPrev = page > 1 && !busy;
  const canNext = page < pages && !busy;
  const go = (target: number) => {
    if (busy || target === page || target < 1 || target > pages) return;
    onPage(target);
  };

  const from = total !== undefined && pageSize ? Math.min((page - 1) * pageSize + 1, total) : undefined;
  const to = total !== undefined && pageSize ? Math.min(page * pageSize, total) : undefined;

  return (
    <nav
      aria-label={t('label')}
      aria-busy={busy || undefined}
      className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-4', className)}
    >
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {from !== undefined && to !== undefined && total !== undefined
          ? t.rich('range', {
              from: number(from),
              to: number(to),
              total: number(total),
              n: (chunks) => <span className="font-medium text-foreground tabular-nums">{chunks}</span>,
            })
          : t('pageOf', { page, pages })}
      </p>

      <ul className="flex divide-x divide-border border border-border bg-background">
        <li>
          <button
            type="button"
            onClick={() => go(page - 1)}
            disabled={!canPrev}
            aria-label={t('previous')}
            className={cn(cell, 'gap-2', canPrev ? idle : off)}
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span className="label-caps hidden sm:inline">{t('previousShort')}</span>
          </button>
        </li>

        {pageWindow(page, pages).map((slot, i) =>
          slot === 'gap' ? (
            <li
              key={`gap-${i}`}
              aria-hidden
              className="hidden h-11 w-8 items-center justify-center text-muted-foreground md:inline-flex"
            >
              <MoreHorizontal className="size-4" />
            </li>
          ) : (
            <li key={slot} className="hidden md:block">
              <button
                type="button"
                onClick={() => go(slot)}
                disabled={busy}
                aria-label={t('goTo', { page: slot })}
                aria-current={slot === page ? 'page' : undefined}
                className={cn(
                  cell,
                  slot === page
                    ? 'bg-primary-fill font-medium text-primary-fill-foreground'
                    : busy
                      ? off
                      : idle,
                )}
              >
                {slot}
              </button>
            </li>
          ),
        )}

        <li aria-hidden className={cn(cell, 'text-muted-foreground md:hidden')}>
          <span className="font-medium text-foreground">{page}</span>
          <span className="px-1.5">/</span>
          {pages}
        </li>

        <li>
          <button
            type="button"
            onClick={() => go(page + 1)}
            disabled={!canNext}
            aria-label={t('next')}
            className={cn(cell, 'gap-2', canNext ? idle : off)}
          >
            <span className="label-caps hidden sm:inline">{t('nextShort')}</span>
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </li>
      </ul>
    </nav>
  );
}
