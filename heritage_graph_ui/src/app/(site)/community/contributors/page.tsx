'use client';

import { getPublicApiUrl } from '@/lib/api-base';
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { Leaderboard } from '@/app/(dashboard)/components/leaderboard-card';
import { motion } from 'framer-motion';
import { IconSparkles } from '@tabler/icons-react';
import { fadeInUp, staggerContainer, glassCard } from '@/lib/design';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ListPager } from '@/components/list-pager';
import { ListEmpty, ListError, ListNoMatches, ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { toListPage, usePagedList } from '@/hooks/use-paged-list';
import { ListSearch } from '@/components/list-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  GitFork,
  CheckCircle,
  FileText,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';

const API_BASE = getPublicApiUrl();

interface Contributor {
  user_id: number;
  username: string;
  full_name: string;
  profile_image: string;
  avatar_url: string;
  contributions_count: number;
  accepted_count: number;
  forks_count: number;
  merged_forks_count: number;
  reviews_count: number;
  revisions_count: number;
  score: number;
  rank: number;
  date_joined: string;
}

export default function ContributorsPage() {
  const { data: session } = useSession();
  const t = useTranslations('list');
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { search: '' },
  });
  const { search } = filters;

  const getHeaders = useCallback(() => {
    const token = (session as any)?.accessToken;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [session]);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (search) params.set('search', search);
    return toListPage(
      await apiFetchJson<{ results?: Contributor[]; count?: number }>(
        `${API_BASE}/data/api/contributors/?${params}`,
        { headers: getHeaders() },
      ),
    );
  }, [page, pageSize, search, getHeaders]);
  const { rows: contributors, total, loading, error, reload } = usePagedList(load);

  return (
    <div className="space-y-6">
      {/* Hero Header */}
      <motion.div initial="hidden" animate="show" variants={staggerContainer} className={`relative overflow-hidden ${glassCard} p-8`}>
        <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
        <motion.div variants={fadeInUp} className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
            <IconSparkles className="w-4 h-4" /> Community
          </div>
          <h1 className="text-3xl font-black text-hero-foreground">
            Our <span className="text-hero-foreground/90">Contributors</span>
          </h1>
          <p className="text-hero-foreground/90 max-w-lg">
            HeritageGraph depends on its community to explore, preserve, and contribute to cultural knowledge.
            {!search && total > 0 && <span className="font-medium text-hero-foreground"> {total} contributors</span>}
            {' '}and counting.
          </p>
        </motion.div>
      </motion.div>

      {/* Leaderboards */}
      <motion.div initial="hidden" animate="show" variants={staggerContainer} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div variants={fadeInUp}><Leaderboard type="Curation" /></motion.div>
        <motion.div variants={fadeInUp}><Leaderboard type="Revisions" /></motion.div>
        <motion.div variants={fadeInUp}><Leaderboard type="Moderation" /></motion.div>
        <motion.div variants={fadeInUp}><Leaderboard type="Forks" /></motion.div>
      </motion.div>

      {/* Contributors Table */}
      <motion.div initial="hidden" animate="show" variants={fadeInUp}>
        <div className={`${glassCard} overflow-hidden`}>
          <div className="p-6 border-b border-primary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-xl font-bold text-foreground">
              All Contributors
            </h2>
            <ListSearch
              value={search}
              onChange={(value) => setFilters({ search: value })}
              label={t('searchPeople')}
              className="sm:w-72"
            />
          </div>
          <div id="contributor-list" className="p-6">
            {error ? (
              <ListError
                message={getApiErrorMessage(error, 'Could not load contributors.')}
                onRetry={() => void reload()}
              />
            ) : contributors === null ? (
              <ListSkeleton />
            ) : contributors.length === 0 ? (
              search ? <ListNoMatches onClear={() => setFilters({ search: '' })} /> : <ListEmpty title="No contributors found." />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[60px]">Rank</TableHead>
                      <TableHead>Contributor</TableHead>
                      <TableHead className="text-center">
                        <span className="flex items-center justify-center gap-1">
                          <FileText className="h-3.5 w-3.5" /> Contributions
                        </span>
                      </TableHead>
                      <TableHead className="text-center">
                        <span className="flex items-center justify-center gap-1">
                          <CheckCircle className="h-3.5 w-3.5" /> Accepted
                        </span>
                      </TableHead>
                      <TableHead className="text-center">
                        <span className="flex items-center justify-center gap-1">
                          <GitFork className="h-3.5 w-3.5" /> Forks
                        </span>
                      </TableHead>
                      <TableHead className="text-center">Reviews</TableHead>
                      <TableHead className="text-right">Score</TableHead>
                      <TableHead className="text-right">Joined</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {contributors.map((c) => (
                      <TableRow key={c.user_id}>
                        <TableCell className="font-semibold text-muted-foreground">
                          #{c.rank}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8">
                              <AvatarImage src={c.profile_image || c.avatar_url} alt={c.username} />
                              <AvatarFallback className="text-xs">
                                {c.username.slice(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="font-medium">{c.username}</div>
                              {c.full_name && (
                                <div className="text-xs text-muted-foreground">{c.full_name}</div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-center font-mono">{c.contributions_count}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant={c.accepted_count > 0 ? 'default' : 'secondary'} className="font-mono">
                            {c.accepted_count}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1">
                            <span className="font-mono">{c.forks_count}</span>
                            {c.merged_forks_count > 0 && (
                              <Badge variant="outline" className="text-[10px] ml-1">
                                {c.merged_forks_count} merged
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-center font-mono">{c.reviews_count}</TableCell>
                        <TableCell className="text-right font-mono font-semibold">{c.score}</TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(c.date_joined), { addSuffix: true })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <ListPager
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  onPage={setPage}
                  onPageSize={setPageSize}
                  listId="contributor-list"
                  busy={loading}
                />
              </>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
