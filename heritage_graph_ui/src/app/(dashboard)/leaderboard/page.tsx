'use client';

import { useFormat } from '@/hooks/use-format';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  Table, TableHead, TableHeader, TableBody, TableRow, TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/tooltip';
import { ListPager } from '@/components/list-pager';
import { ListError, TableSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { ListFilter, ListSearch } from '@/components/list-controls';
import { SimpleRankAvatar, type TierType } from '@/components/rank-avatar';
import { cn } from '@/lib/utils';
import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  IconTrophy, IconMedal, IconStar, IconFileText,
  IconChecks, IconEye, IconGitBranch, IconUsers,
} from '@tabler/icons-react';

import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/api-base';

const API_BASE_URL = getPublicApiUrl();

const fadeInUp = {
  hidden: { opacity: 0, y: 40 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5 } },
};
const staggerContainer = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.2 } },
};

interface LeaderboardEntry {
  rank: number;
  user_id: number;
  username: string;
  full_name: string;
  institution: string;
  country: string;
  profile_image: string;
  score: number;
  entities: number;
  accepted_entities: number;
  reviews: number;
  revisions: number;
  submissions: number;
  accepted_submissions: number;
}

interface LeaderboardStats {
  total_contributors: number;
  total_score: number;
  total_entities: number;
  total_reviews: number;
}

function rankIcon(rank: number) {
  if (rank === 1) return <IconTrophy className="w-5 h-5 text-warning" />;
  if (rank === 2) return <IconMedal className="w-5 h-5 text-muted-foreground" />;
  if (rank === 3) return <IconMedal className="w-5 h-5 text-warning" />;
  return null;
}

function rankBadge(rank: number) {
  if (rank === 1) return 'bg-warning-soft text-warning border-warning/30';
  if (rank === 2) return 'bg-muted text-muted-foreground border-border';
  if (rank === 3) return 'bg-warning-soft text-warning border-warning/30';
  return 'bg-muted text-muted-foreground border-border';
}

function getTierFromScore(score: number): TierType {
  if (score >= 4000) return 'grandkeeper';
  if (score >= 2500) return 'archivist';
  if (score >= 1000) return 'curator';
  if (score >= 300) return 'scholar';
  return 'apprentice';
}

export default function LeaderboardPage() {
  const { number } = useFormat();
  const t = useTranslations('leaderboard');
  const [data, setData] = useState<LeaderboardEntry[]>([]);
  const tList = useTranslations('list');
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { search: '', institution: 'all' },
  });
  const { search, institution: institutionFilter } = filters;
  const [filteredCount, setFilteredCount] = useState(0);
  const [institutions, setInstitutions] = useState<string[]>([]);
  const [stats, setStats] = useState<LeaderboardStats>({
    total_contributors: 0, total_score: 0, total_entities: 0, total_reviews: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const fetchLeaderboard = useCallback(async (params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    institution?: string;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const sp = new URLSearchParams();
      sp.set('page', String(params?.page ?? 1));
      sp.set('page_size', String(params?.pageSize ?? 20));
      if (params?.search) sp.set('search', params.search);
      if (params?.institution && params.institution !== 'all') sp.set('institution', params.institution);

      const json = await apiFetchJson<{
        results?: LeaderboardEntry[];
        total_pages?: number;
        count?: number;
        institutions?: string[];
        stats?: LeaderboardStats;
      }>(`${API_BASE_URL}/data/leaderboard/?${sp}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      setData(json.results ?? []);
      setFilteredCount(json.count ?? 0);
      setInstitutions(json.institutions ?? []);
      setStats(json.stats ?? { total_contributors: 0, total_score: 0, total_entities: 0, total_reviews: 0 });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const message = getApiErrorMessage(err, 'Could not load the leaderboard.');
      setError(message);
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaderboard({
      page,
      pageSize,
      search,
      institution: institutionFilter,
    });
  }, [page, pageSize, search, institutionFilter, fetchLeaderboard]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  return (
    <TooltipProvider>
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Hero Header */}
        <motion.div
          initial="hidden"
          animate="show"
          variants={staggerContainer}
          className="relative overflow-hidden border bg-card"
        >
          <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
          <motion.div
            variants={fadeInUp}
            className="relative z-10 flex items-center justify-between p-8 md:p-10"
          >
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
                <IconTrophy className="w-4 h-4" /> Top Contributors
              </div>
              <h1 className="text-3xl md:text-4xl font-black text-hero-foreground">
                Leader
                <span className="text-hero-foreground/90">
                  board
                </span>
              </h1>
              <p className="text-hero-foreground/90 max-w-lg text-sm">
                Recognizing the community members who drive heritage preservation forward.
              </p>
            </div>
            <div className="hidden md:block">
              <div className="p-4 bg-hero-foreground/20 border border-hero-foreground/30">
                <IconTrophy className="w-12 h-12 text-warning" />
              </div>
            </div>
          </motion.div>
        </motion.div>

        {/* Summary Cards */}
        <motion.div
          initial="hidden"
          animate="show"
          variants={staggerContainer}
          className="grid grid-cols-2 md:grid-cols-4 gap-4"
        >
          {[
            { label: 'Contributors', value: stats.total_contributors, icon: IconUsers, color: 'text-primary' },
            { label: 'Total Points', value: stats.total_score, icon: IconStar, color: 'text-warning' },
            { label: 'Entities', value: stats.total_entities, icon: IconFileText, color: 'text-success' },
            { label: 'Reviews', value: stats.total_reviews, icon: IconEye, color: 'text-primary' },
          ].map((stat) => (
            <motion.div
              key={stat.label}
              variants={fadeInUp}
              className="border bg-card p-4"
            >
              <div className="flex items-center gap-3">
                <div className={cn('p-2 bg-muted', stat.color)}>
                  <stat.icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{number(stat.value)}</p>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                </div>
              </div>
            </motion.div>
          ))}
        </motion.div>

        {/* Filters */}
        <motion.div
          initial="hidden"
          animate="show"
          variants={fadeInUp}
          className="border bg-card p-4"
        >
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <ListSearch
              value={search}
              onChange={(value) => setFilters({ search: value })}
              label={tList('searchPeople')}
              className="sm:max-w-xs"
            />
            <ListFilter
              label={t('columns.institution')}
              value={institutionFilter}
              onChange={(institution) => setFilters({ institution })}
              options={[
                { value: 'all', label: t('allInstitutions') },
                ...institutions.map((name) => ({ value: name, label: name })),
              ]}
            />
            <div className="ml-auto text-sm text-muted-foreground hidden sm:block">
              {filteredCount} contributor{filteredCount !== 1 ? 's' : ''}
            </div>
          </div>
        </motion.div>

        {/* Table */}
        <motion.div
          initial="hidden"
          whileInView="show"
          viewport={{ once: true }}
          variants={fadeInUp}
          className="border bg-card"
        >
          <div id="leaderboard-table" className="p-6">
            {error ? (
              <ListError
                message={error}
                onRetry={() => void fetchLeaderboard({ page, pageSize, search, institution: institutionFilter })}
              />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[70px]">Rank</TableHead>
                      <TableHead>{t('columns.contributor')}</TableHead>
                      <TableHead className="hidden lg:table-cell">{t('columns.institution')}</TableHead>
                      <TableHead className="hidden md:table-cell text-center">{t('columns.breakdown')}</TableHead>
                      <TableHead className="text-right">{t('columns.score')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading && data.length === 0 ? (
                      <TableSkeleton columns={5} />
                    ) : data.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-12 text-muted-foreground">
                          No contributors found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      data.map((entry) => (
                        <TableRow
                          key={entry.user_id}
                          className={cn(
                            'transition-colors',
                            entry.rank === 1 && 'bg-medal-gold-soft',
                            entry.rank === 2 && 'bg-muted/60',
                            entry.rank === 3 && 'bg-medal-bronze-soft',
                          )}
                        >
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              {rankIcon(entry.rank)}
                              <Badge
                                variant="outline"
                                className={cn('text-xs font-bold tabular-nums', rankBadge(entry.rank))}
                              >
                                #{entry.rank}
                              </Badge>
                            </div>
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center gap-3">
                              <SimpleRankAvatar
                                src={entry.profile_image}
                                name={entry.full_name || entry.username}
                                tier={getTierFromScore(entry.score)}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="font-medium truncate">
                                  {entry.full_name || entry.username}
                                </p>
                                {entry.full_name && (
                                  <p className="text-xs text-muted-foreground truncate">
                                    @{entry.username}
                                  </p>
                                )}
                                {entry.country && (
                                  <p className="text-xs text-muted-foreground lg:hidden">
                                    {entry.country}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="hidden lg:table-cell">
                            <div className="min-w-0">
                              <p className="text-sm truncate">{entry.institution || '\u2014'}</p>
                              {entry.country && (
                                <p className="text-xs text-muted-foreground">{entry.country}</p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="hidden md:table-cell">
                            <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex items-center gap-1">
                                    <IconFileText className="w-3.5 h-3.5" />
                                    {entry.entities}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {entry.entities} entities ({entry.accepted_entities} accepted)
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex items-center gap-1">
                                    <IconEye className="w-3.5 h-3.5" />
                                    {entry.reviews}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>{entry.reviews} reviews</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex items-center gap-1">
                                    <IconGitBranch className="w-3.5 h-3.5" />
                                    {entry.revisions}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>{entry.revisions} revisions</TooltipContent>
                              </Tooltip>
                              {entry.submissions > 0 && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="inline-flex items-center gap-1">
                                      <IconChecks className="w-3.5 h-3.5" />
                                      {entry.submissions}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {entry.submissions} legacy submissions ({entry.accepted_submissions} accepted)
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="text-right">
                            <span className="text-lg font-bold tabular-nums">{entry.score}</span>
                            <span className="text-xs text-muted-foreground ml-1">pts</span>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>

                <ListPager
                  page={page}
                  pageSize={pageSize}
                  total={filteredCount}
                  onPage={setPage}
                  onPageSize={setPageSize}
                  listId="leaderboard-table"
                  busy={loading}
                />
              </>
            )}
          </div>
        </motion.div>

        {/* Scoring Legend */}
        <motion.div
          initial="hidden"
          whileInView="show"
          viewport={{ once: true }}
          variants={fadeInUp}
          className="border bg-card p-5"
        >
          <h3 className="text-sm font-semibold mb-1">{t('scoring.title')}</h3>
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
            {t('scoring.lead')}{' '}
            <Link href="/progression" className="font-medium text-primary underline underline-offset-2">
              {t('scoring.progressionLink')}
            </Link>
            {t('scoring.leadSuffix')}
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+10</Badge>
              Accepted entity
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+5</Badge>
              Review decision
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+3</Badge>
              Submitted entity
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+2</Badge>
              Revision authored
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+10</Badge>
              Accepted submission (legacy)
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px]">+3</Badge>
              Submitted (legacy)
            </div>
          </div>
        </motion.div>
      </div>
    </TooltipProvider>
  );
}
