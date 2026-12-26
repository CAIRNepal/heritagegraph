'use client';

import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { getPublicApiUrl } from '@/lib/api-base';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { ListPager } from '@/components/list-pager';
import { ListError, TableSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { usePagedList } from '@/hooks/use-paged-list';
import { limitOffsetSearchParams } from '@/lib/drf-pagination';
import { ListSearch } from '@/components/list-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface PlatformAdminUserRow {
  id: string;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  date_joined: string;
  groups: string[];
  reviewer_role: { id: string; role: string; is_active: boolean } | null;
}

interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

function formatRole(role: string, t: ReturnType<typeof useTranslations<'platformAdmin'>>): string {
  if (role === 'community_reviewer') return t('roleCommunity');
  if (role === 'domain_expert') return t('roleDomain');
  if (role === 'expert_curator') return t('roleCurator');
  return role;
}

export default function PlatformAdminUsersPage() {
  const { data: session, status } = useSession();
  const t = useTranslations('platformAdmin');
  const tNav = useTranslations('nav');
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { search: '' },
  });
  const { search } = filters;
  const token = status === 'authenticated' ? session?.accessToken : undefined;

  const load = useCallback(() => {
    const params = limitOffsetSearchParams(page, pageSize, { ordering: '-date_joined', search });
    return apiFetchJson<Paginated<PlatformAdminUserRow>>(
      `${getPublicApiUrl()}/data/api/platform-admin/users/?${params}`,
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } },
    );
  }, [token, page, pageSize, search]);
  const { rows, total, loading, error, reload } = usePagedList(token ? load : null);

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">{tNav('platformAdmin')}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{t('usersTitle')}</h1>
      </div>

      <ListSearch
        value={search}
        onChange={(value) => setFilters({ search: value })}
        label={t('searchPlaceholder')}
        className="sm:max-w-md"
      />

      {error ? <ListError message={getApiErrorMessage(error, t('loadError'))} onRetry={() => void reload()} /> : null}

      <div id="platform-users" className="border bg-card" aria-busy={loading}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tNav('platformAdminUsers')}</TableHead>
              <TableHead>{t('groups')}</TableHead>
              <TableHead>{t('reviewerRole')}</TableHead>
              <TableHead className="w-[120px]">{t('dateJoined')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              error ? null : <TableSkeleton columns={4} />
            ) : !rows.length ? (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">
                  {t('noUsers')}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <Link
                      href={`/platform-admin/users/${u.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {u.username || u.email}
                    </Link>
                    <div className="text-xs text-muted-foreground">{u.email}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {u.is_staff ? (
                        <Badge variant="secondary" className="text-[10px]">
                          {t('staffBadge')}
                        </Badge>
                      ) : null}
                      {u.is_superuser ? (
                        <Badge variant="outline" className="text-[10px]">
                          {t('superuserBadge')}
                        </Badge>
                      ) : null}
                      {!u.is_active ? (
                        <Badge variant="destructive" className="text-[10px]">
                          {t('inactiveBadge')}
                        </Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[200px] text-xs text-muted-foreground">
                    {u.groups.length ? u.groups.join(', ') : t('none')}
                  </TableCell>
                  <TableCell className="text-sm">
                    {u.reviewer_role?.is_active ? (
                      <span>{formatRole(u.reviewer_role.role, t)}</span>
                    ) : (
                      t('none')
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    {u.date_joined
                      ? new Date(u.date_joined).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })
                      : t('none')}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <ListPager
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={setPageSize}
        listId="platform-users"
        busy={loading}
      />
    </div>
  );
}
