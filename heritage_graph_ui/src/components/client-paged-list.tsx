'use client';

import { useId, type ReactNode } from 'react';

import { ListPager } from '@/components/list-pager';
import { useListState } from '@/hooks/use-list-state';

interface ClientPagedListProps<T> {
  items: readonly T[];
  /** Names the page number in the URL; unique among the lists on the page. */
  prefix: string;
  pageSize?: number;
  /** Draws the rows of the current page; `offset` is the index of the first one. */
  children: (visible: T[], offset: number) => ReactNode;
}

/**
 * Pages a list that arrives whole inside a larger answer (a validation report,
 * a project). For anything the server can page, use `usePagedList` instead.
 */
export function ClientPagedList<T>({ items, prefix, pageSize = 20, children }: ClientPagedListProps<T>) {
  const id = useId();
  const list = useListState({ prefix, pageSize });
  const offset = (list.page - 1) * list.pageSize;
  return (
    <div>
      <div id={id}>{children(items.slice(offset, offset + list.pageSize), offset)}</div>
      <ListPager
        page={list.page}
        pageSize={list.pageSize}
        pageSizes={list.pageSizes}
        total={items.length}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        listId={id}
      />
    </div>
  );
}
