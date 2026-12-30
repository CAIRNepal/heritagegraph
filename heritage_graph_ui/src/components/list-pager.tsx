'use client';

import { ArrowLeft, ArrowRight, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId } from 'react';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PAGE_SIZES } from '@/hooks/use-list-state';
import { totalPages } from '@/lib/drf-pagination';
import { pageWindow } from '@/lib/page-window';
import { cn } from '@/lib/utils';
import { useFormat } from '@/hooks/use-format';

interface ListPagerProps {
  page: number;
  pageSize: number;
  /** Total rows across all pages, from the server's count. */
  total: number;
  onPage: (page: number, options?: { replace?: boolean }) => void;
  /** Offer "rows per page"; leave out where the API fixes the size. */
  onPageSize?: (size: number) => void;
  pageSizes?: readonly number[];
  /** Id of the list element; it is scrolled into view when the page changes. */
  listId?: string;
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

/**
 * The one pager of the app: "x to y of n", rows per page, and page numbers.
 * Renders nothing while the whole list fits on the smallest page.
 */
export function ListPager(props: ListPagerProps) {
  const { page, pageSize, total, onPage, onPageSize, pageSizes = PAGE_SIZES, busy } = props;
  const pages = totalPages(total, pageSize);
  const beyondEnd = !busy && page > pages;

  // The last row of the last page was removed, or an old link names a page
  // that no longer exists: show the last page instead of an empty one.
  useEffect(() => {
    if (beyondEnd) onPage(pages, { replace: true });
  }, [beyondEnd, pages, onPage]);

  const canResize = onPageSize !== undefined && total > Math.min(...pageSizes);
  if (pages <= 1 && !canResize) return null;
  return <PagerStrip {...props} pages={pages} canResize={canResize} />;
}

function PagerStrip({
  page,
  pages,
  pageSize,
  total,
  onPage,
  onPageSize,
  pageSizes = PAGE_SIZES,
  canResize,
  listId,
  busy = false,
  className,
}: ListPagerProps & { pages: number; canResize: boolean }) {
  const t = useTranslations('pager');
  const sizeId = useId();
  const { number } = useFormat();

  const canPrev = page > 1 && !busy;
  const canNext = page < pages && !busy;
  const go = (target: number) => {
    if (busy || target === page || target < 1 || target > pages) return;
    onPage(target);
    const list = listId ? document.getElementById(listId) : null;
    if (list) {
      list.style.scrollMarginTop = '6rem';
      list.scrollIntoView({ block: 'start' });
    }
  };

  const from = Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);

  return (
    <nav
      aria-label={t('label')}
      aria-busy={busy || undefined}
      className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-4', className)}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t.rich('range', {
            from: number(from),
            to: number(to),
            total: number(total),
            n: (chunks) => <span className="font-medium text-foreground tabular-nums">{chunks}</span>,
          })}
        </p>
        {canResize && onPageSize ? (
          <div className="flex items-center gap-2">
            <span id={sizeId} className="text-sm text-muted-foreground">
              {t('rowsPerPage')}
            </span>
            <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))} disabled={busy}>
              <SelectTrigger aria-labelledby={sizeId} className="w-20 tabular-nums data-[size=default]:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pageSizes.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      {pages > 1 ? (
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
      ) : null}
    </nav>
  );
}
