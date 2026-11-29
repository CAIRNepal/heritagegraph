'use client';

/**
 * Contributors: a credits list, not a competition.
 *
 * With a handful of contributors, ranks and points measured the wrong thing
 * (volume, not accepted work: the top "score" could have nothing accepted).
 * This lists the people whose work is in the graph, by how many of their
 * records were accepted, with the date they joined. Names are the display
 * name the person gave; an email-derived username is never shown. People who
 * opted out of the directory are not listed at all.
 */

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { IconSearch } from '@tabler/icons-react';

import { PageHeader } from '@/components/page-pattern';
import { StateView } from '@/components/state-view';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getPublicApiUrl } from '@/lib/api-base';
import { apiFetchJson } from '@/lib/api-client';
import { wideColumn } from '@/lib/design';

interface Contributor {
  user_id: number;
  full_name: string;
  profile_image: string;
  avatar_url: string;
  accepted_count: number;
  reviews_count: number;
  date_joined: string;
}

const API_BASE = `${getPublicApiUrl()}/api/v1`;

export default function ContributorsPage() {
  const t = useTranslations('contributorsPage');
  const tStates = useTranslations('states');
  const locale = useLocale();
  const [rows, setRows] = useState<Contributor[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const load = useCallback(async () => {
    setFailed(false);
    setRows(null);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '30' });
      if (search.trim()) params.set('search', search.trim());
      const data = await apiFetchJson<{ results?: Contributor[]; total_pages?: number }>(
        `${API_BASE}/data/api/contributors/?${params}`,
      );
      // Credits are for accepted work, ordered by it.
      const list = (data.results ?? [])
        .filter((c) => c.accepted_count > 0 || c.reviews_count > 0)
        .sort((a, b) => b.accepted_count - a.accepted_count);
      setRows(list);
      setTotalPages(data.total_pages || 1);
    } catch {
      setFailed(true);
    }
  }, [page, search]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const joined = (iso: string) =>
    new Date(iso).toLocaleDateString(locale === 'ne' ? 'ne-NP' : 'en-GB', { month: 'long', year: 'numeric' });

  return (
    <div className={`${wideColumn} max-w-4xl py-10`}>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lede={t('lede')}
        actions={
          <Button asChild variant="outline">
            <Link href="/contribute">{t('join')}</Link>
          </Button>
        }
      />

      <div className="relative mb-6 max-w-sm">
        <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('search')}
          aria-label={t('search')}
          className="pl-9"
        />
      </div>

      {failed ? (
        <StateView kind="error" action={{ label: tStates('tryAgain'), onClick: load }} />
      ) : rows === null ? (
        <StateView kind="loading" />
      ) : rows.length === 0 ? (
        <StateView
          kind="empty"
          title={search ? t('noMatch') : t('none')}
          action={search ? undefined : { label: t('join'), href: '/contribute' }}
        />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {rows.map((c) => {
            const name = c.full_name.trim() || t('unnamed');
            return (
              <li key={c.user_id} className="flex items-center gap-4 px-5 py-4">
                <Avatar className="size-10">
                  <AvatarImage src={c.avatar_url || c.profile_image || undefined} alt="" />
                  <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-sm text-muted-foreground">{t('since', { date: joined(c.date_joined) })}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-medium">{t('accepted', { count: c.accepted_count })}</p>
                  {c.reviews_count > 0 ? (
                    <p className="text-muted-foreground">{t('reviews', { count: c.reviews_count })}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="mt-6 flex items-center justify-between">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ← {t('previous')}
          </Button>
          <span className="text-sm text-muted-foreground">{t('pageOf', { page, total: totalPages })}</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            {t('next')} →
          </Button>
        </div>
      ) : null}

      <p className="mt-8 text-sm text-muted-foreground">
        {t('optOut')}{' '}
        <Link href="/account" className="text-primary underline-offset-4 hover:underline">
          {t('settings')}
        </Link>
      </p>
    </div>
  );
}
