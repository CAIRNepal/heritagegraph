'use client';

/**
 * The dashboard's panels. Each one owns a single backend call (see
 * lib/dashboard-api.ts) and its loading, empty and error states, so a failure
 * in one never blanks the page.
 */

import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  IconArrowRight,
  IconBell,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconEdit,
  IconFileText,
  IconInbox,
  type IconProps,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import {
  categoryRows,
  countByStatus,
  fetchCatalogueSummary,
  fetchLeaderboard,
  fetchMonthlyStats,
  fetchMyRecords,
  fetchNotifications,
  fetchProgress,
  fetchRecentlyPublished,
  latestRecords,
  STATUS_GROUPS,
  statusGroup,
  type CatalogueSummary,
  type Leaderboard,
  type MonthlyStats,
  type MyRecords,
  type NotificationRow,
  type Progress,
  type StatusGroup,
} from '@/lib/dashboard-api';
import type { FeaturedRow } from '@/lib/landing-api';
import { landingCategoryHref, landingRecordHref, LANDING_CATEGORIES, type LandingCategory } from '@/lib/landing-routes';
import { cn } from '@/lib/utils';

// ── Shared pieces ────────────────────────────────────────────────────────────

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/** Runs `load` when `key` changes (null key = do not run) and exposes a retry. */
function useLoad<T>(load: (() => Promise<T>) | null, key: unknown): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!load) return;
    let live = true;
    setState({ status: 'loading' });
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
    };
    // `load` is rebuilt every render; `key` says when its inputs changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return [state, useCallback(() => setAttempt((n) => n + 1), [])];
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const LINK = cn(
  'inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline',
  FOCUS,
);

interface PanelProps {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

function Panel({ id, title, action, children, className }: PanelProps) {
  return (
    <section aria-labelledby={id} className={cn('border bg-card p-5 md:p-6', className)}>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="font-serif text-xl leading-tight text-foreground">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Skeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('space-y-3', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-5 animate-pulse bg-muted motion-reduce:animate-none" />
      ))}
    </div>
  );
}

function ErrorLine({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <span>{message}</span>
      {onRetry && retryLabel ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

// ── Published catalogue ──────────────────────────────────────────────────────

const CONTRIBUTE_ROUTE: Record<LandingCategory, string> = {
  monuments: '/contribute/monument',
  festivals: '/contribute/festival',
  deities: '/contribute/deity',
  persons: '/contribute/person',
  guthis: '/contribute/guthi',
  rituals: '/contribute/ritual',
};

interface CatalogueData {
  summary: CatalogueSummary;
  community: Leaderboard['stats'] | null;
}

async function loadCatalogue(): Promise<CatalogueData> {
  const [summary, board] = await Promise.all([
    fetchCatalogueSummary(),
    fetchLeaderboard(1).catch(() => null),
  ]);
  return { summary, community: board?.stats ?? null };
}

/**
 * What the archive holds: one ranked bar per category, scaled to the largest,
 * with the count and its share of the whole printed beside it. Empty
 * categories are listed as gaps to fill, not drawn as zero-length bars.
 */
export function CataloguePanel() {
  const t = useTranslations('dashboard.home.catalogue');
  const tCat = useTranslations('landingHome.categories.items');
  const format = useFormatter();
  const [state, retry] = useLoad(loadCatalogue, 'catalogue');

  return (
    <Panel
      id="catalogue-h"
      title={t('title')}
      action={
        <Link href="/heritage-museum" className={LINK}>
          {t('browse')}
          <IconArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {state.status === 'loading' ? <Skeleton rows={6} /> : null}
      {state.status === 'error' ? (
        <ErrorLine message={t('loadError')} onRetry={retry} retryLabel={t('retry')} />
      ) : null}
      {state.status === 'ready' ? (
        <>
          <p className="font-serif text-4xl leading-none tabular-nums text-foreground">
            {t('total', { total: state.data.summary.total })}
          </p>
          {state.data.community ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {t('community', {
                contributors: state.data.community.total_contributors,
                reviews: state.data.community.total_reviews,
              })}
            </p>
          ) : null}

          <ul aria-label={t('chartLabel')} className="mt-6 space-y-1">
            {categoryRows(state.data.summary).map((row) => {
              const label = tCat(row.category);
              if (row.count === 0) {
                return (
                  <li
                    key={row.category}
                    className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-4 py-1.5 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]"
                  >
                    <span className="text-muted-foreground">{label}</span>
                    <span className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
                      {t('gap')}
                      <Link href={CONTRIBUTE_ROUTE[row.category]} className={LINK}>
                        {t('addFirst')}
                        <IconArrowRight className="size-3.5" aria-hidden />
                      </Link>
                    </span>
                  </li>
                );
              }
              const share = format.number(row.share, { maximumFractionDigits: row.share < 1 ? 1 : 0 });
              return (
                <li key={row.category}>
                  <Link
                    href={landingCategoryHref(row.category)}
                    title={`${label}: ${format.number(row.count)} · ${t('share', { share })}`}
                    className={cn(
                      'group grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-4 py-1.5 text-sm hover:bg-muted/50 sm:grid-cols-[9rem_minmax(0,1fr)_7rem]',
                      FOCUS,
                    )}
                  >
                    <span className="font-medium text-foreground group-hover:underline underline-offset-4">
                      {label}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="relative h-2.5 flex-1 bg-muted" aria-hidden="true">
                        <span
                          className="absolute inset-y-0 left-0 rounded-r-[4px] bg-chart-1"
                          style={{ width: `${Math.max(row.barPercent, 1.5)}%` }}
                        />
                      </span>
                      <span className="w-10 text-right tabular-nums text-foreground sm:hidden">
                        {format.number(row.count)}
                      </span>
                    </span>
                    <span className="hidden text-right tabular-nums sm:block">
                      <span className="text-foreground">{format.number(row.count)}</span>
                      <span className="ml-2 text-muted-foreground">{share}%</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </Panel>
  );
}

// ── Your records ─────────────────────────────────────────────────────────────

const STATUS_STYLE: Record<StatusGroup, { icon: ComponentType<IconProps>; tone: string }> = {
  pending: { icon: IconClock, tone: 'text-foreground' },
  revise: { icon: IconEdit, tone: 'text-warning' },
  accepted: { icon: IconCircleCheck, tone: 'text-success' },
  draft: { icon: IconFileText, tone: 'text-muted-foreground' },
  rejected: { icon: IconCircleX, tone: 'text-destructive' },
};

function StatusLabel({ group }: { group: StatusGroup }) {
  const t = useTranslations('dashboard.home.mine.status');
  const { icon: Icon, tone } = STATUS_STYLE[group];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', tone)}>
      <Icon className="size-4" aria-hidden />
      {t(group)}
    </span>
  );
}

interface MineData {
  records: MyRecords;
  stats: MonthlyStats | null;
}

async function loadMine(token: string): Promise<MineData> {
  const [records, stats] = await Promise.all([
    fetchMyRecords(token),
    fetchMonthlyStats(token).catch(() => null),
  ]);
  return { records, stats };
}

/** The signed-in contributor's own records, by review status, and their monthly figures. */
export function MyRecordsPanel({ token }: { token: string }) {
  const t = useTranslations('dashboard.home.mine');
  const format = useFormatter();
  const [state, retry] = useLoad(() => loadMine(token), token);

  return (
    <Panel
      id="mine-h"
      title={t('title')}
      action={
        <Link href="/contribute/my-contributions" className={LINK}>
          {t('viewAll')}
          <IconArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {state.status === 'loading' ? <Skeleton rows={4} /> : null}
      {state.status === 'error' ? (
        <ErrorLine message={t('loadError')} onRetry={retry} retryLabel={t('retry')} />
      ) : null}
      {state.status === 'ready' ? <MyRecordsBody data={state.data} format={format} /> : null}
    </Panel>
  );
}

function MyRecordsBody({ data, format }: { data: MineData; format: ReturnType<typeof useFormatter> }) {
  const t = useTranslations('dashboard.home.mine');
  const { records, stats } = data;

  if (records.count === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-md text-pretty text-sm text-muted-foreground">{t('empty')}</p>
        <Button asChild>
          <Link href="/contribute">{t('startFirst')}</Link>
        </Button>
      </div>
    );
  }

  const counts = countByStatus(records.results);
  const latest = latestRecords(records.results, 5);

  return (
    <div className="space-y-6">
      <dl aria-label={t('statusLabel')} className="grid grid-cols-2 gap-px border bg-border sm:grid-cols-5">
        {STATUS_GROUPS.map((g) => (
          <div key={g} className="bg-card p-3 last:col-span-2 sm:last:col-span-1">
            <dt>
              <StatusLabel group={g} />
            </dt>
            <dd className="mt-1 font-serif text-2xl tabular-nums text-foreground">{format.number(counts[g])}</dd>
          </div>
        ))}
      </dl>
      {records.count > records.results.length ? (
        <p className="text-xs text-muted-foreground">
          {t('partial', { shown: records.results.length, count: records.count })}
        </p>
      ) : null}

      <div>
        <h3 className="text-sm font-semibold text-foreground">{t('latest')}</h3>
        <ul className="mt-2 divide-y border-y">
          {latest.map((r) => {
            const group = statusGroup(r.status);
            return (
              <li key={r.entity_id}>
                <Link
                  href={`/knowledge/entity/view/${encodeURIComponent(r.entity_id)}`}
                  className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 hover:bg-muted/40', FOCUS)}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{r.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('updated', { when: format.relativeTime(new Date(r.updated_at)) })}
                    </span>
                  </span>
                  {group ? <StatusLabel group={group} /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {stats ? (
        <dl className="grid gap-4 border-t pt-5 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">{t('thisMonth')}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {format.number(stats.submissions_this_month)}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {t('thisMonthBasis', { last: stats.submissions_last_month })}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('acceptance')}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {stats.approval_rate === null ? (
                <span className="text-sm font-normal text-muted-foreground">{t('acceptanceNone')}</span>
              ) : (
                <>
                  {format.number(stats.approval_rate, { maximumFractionDigits: 0 })}%
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {t('acceptanceBasis', { accepted: stats.accepted_count, reviewed: stats.total_reviewed })}
                  </span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('total')}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {format.number(stats.total_submissions)}
            </dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}

/** Signed out: say what this space would show, and offer sign-in. */
export function SignInPanel() {
  const t = useTranslations('dashboard.home.mine');
  return (
    <Panel id="mine-h" title={t('signInTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-md text-pretty text-sm text-muted-foreground">{t('signInBody')}</p>
        <Button type="button" onClick={() => void signIn('google')}>
          {t('signIn')}
        </Button>
      </div>
    </Panel>
  );
}

// ── Review queue (reviewers only) ────────────────────────────────────────────

export function ReviewQueuePanel({ count }: { count: number }) {
  const t = useTranslations('dashboard.home.review');
  return (
    <section aria-labelledby="review-h" className="border border-foreground bg-card p-5">
      <div className="flex items-start gap-3">
        <IconInbox className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="review-h" className="font-serif text-lg leading-tight">
            {t('title')}
          </h2>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">{t('waiting', { count })}</p>
        </div>
      </div>
      <Button asChild className="mt-4 w-full">
        <Link href="/review">{t('open')}</Link>
      </Button>
    </section>
  );
}

// ── Progress ─────────────────────────────────────────────────────────────────

const TRACKS = ['curation', 'annotation', 'verification', 'exhibition'] as const;

export function ProgressPanel({ token }: { token: string }) {
  const t = useTranslations('dashboard.home.progress');
  const [state] = useLoad(() => fetchProgress(token), token);

  if (state.status === 'error' || (state.status === 'ready' && !state.data)) return null;

  return (
    <Panel
      id="progress-h"
      title={t('title')}
      action={
        <Link href="/progression" className={LINK}>
          {t('details')}
        </Link>
      }
    >
      {state.status === 'loading' ? <Skeleton rows={4} /> : null}
      {state.status === 'ready' && state.data ? <ProgressBody progress={state.data} /> : null}
    </Panel>
  );
}

function ProgressBody({ progress }: { progress: Progress }) {
  const t = useTranslations('dashboard.home.progress');
  const byId = new Map(progress.tracks.map((tr) => [tr.id, tr]));
  return (
    <div className="space-y-5">
      <div>
        <p className="font-serif text-3xl leading-none tabular-nums">{t('points', { points: progress.totalPoints })}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('rankLine', { tier: progress.tier, rank: progress.rank })}
        </p>
        <div className="mt-3 h-1.5 bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-r-[4px] bg-chart-1"
            style={{ width: `${Math.min(100, Math.max(progress.progressPercent, 1))}%` }}
          />
        </div>
        {progress.nextMilestone ? (
          <p className="mt-2 text-xs text-muted-foreground">{progress.nextMilestone}</p>
        ) : null}
      </div>
      <dl className="space-y-3">
        {TRACKS.map((id) => {
          const tr = byId.get(id);
          if (!tr) return null;
          return (
            <div key={id}>
              <div className="flex items-baseline justify-between text-sm">
                <dt className="text-foreground">{t(`tracks.${id}`)}</dt>
                <dd className="tabular-nums text-muted-foreground">
                  {t('trackValue', { points: tr.points, next: tr.nextTierPoints })}
                </dd>
              </div>
              <div className="mt-1.5 h-1.5 bg-muted" aria-hidden="true">
                <div
                  className="h-full rounded-r-[4px] bg-chart-1/70"
                  style={{ width: `${Math.min(100, tr.percentage)}%` }}
                />
              </div>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

// ── Notifications ────────────────────────────────────────────────────────────

export function NotificationsPanel({ token }: { token: string }) {
  const t = useTranslations('dashboard.home.notifications');
  const format = useFormatter();
  const [state] = useLoad(() => fetchNotifications(token), token);

  if (state.status === 'error') return null;

  return (
    <Panel id="notifications-h" title={t('title')}>
      {state.status === 'loading' ? <Skeleton rows={3} /> : null}
      {state.status === 'ready' && state.data.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconBell className="size-4" aria-hidden />
          {t('empty')}
        </p>
      ) : null}
      {state.status === 'ready' && state.data.length > 0 ? (
        <ul className="-my-2 divide-y">
          {state.data.map((n: NotificationRow) => {
            const body = (
              <>
                <span className="flex items-start gap-2">
                  {!n.is_read ? (
                    <span className="mt-1.5 size-2 shrink-0 bg-primary" aria-label={t('unread')} role="img" />
                  ) : null}
                  <span className={cn('text-pretty text-sm', n.is_read ? 'text-muted-foreground' : 'text-foreground')}>
                    {n.message}
                  </span>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {format.relativeTime(new Date(n.created_at))}
                </span>
              </>
            );
            return (
              <li key={n.notification_id} className="py-2.5">
                {n.link ? (
                  <Link href={n.link} className={cn('block hover:underline underline-offset-4', FOCUS)}>
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Panel>
  );
}

// ── Recently published ───────────────────────────────────────────────────────

export function RecentlyPublishedPanel() {
  const t = useTranslations('dashboard.home.recent');
  const tCat = useTranslations('landingHome.categories.items');
  const [state] = useLoad<FeaturedRow[]>(() => fetchRecentlyPublished(6), 'recent');

  const categoryLabel = (row: FeaturedRow) =>
    (LANDING_CATEGORIES as readonly string[]).includes(row.resource)
      ? tCat(row.resource as LandingCategory)
      : row.type;

  return (
    <Panel id="recent-h" title={t('title')}>
      {state.status === 'loading' ? <Skeleton rows={4} /> : null}
      {state.status === 'error' ? <ErrorLine message={t('loadError')} /> : null}
      {state.status === 'ready' && state.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : null}
      {state.status === 'ready' && state.data.length > 0 ? (
        <ul className="grid gap-x-8 md:grid-cols-2">
          {state.data.map((row) => (
            <li key={`${row.resource}-${row.id}`} className="border-t first:border-t-0 md:[&:nth-child(2)]:border-t-0">
              <Link
                href={landingRecordHref(row.resource, row.id, row.segment)}
                className={cn('group block py-3', FOCUS)}
              >
                <span className="text-xs font-medium text-muted-foreground">{categoryLabel(row)}</span>
                <span className="mt-0.5 block font-serif text-lg leading-snug text-foreground group-hover:underline underline-offset-4">
                  {row.name}
                </span>
                {row.summary ? (
                  <span className="mt-0.5 line-clamp-1 text-sm text-muted-foreground first-letter:uppercase">
                    {row.summary}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

// ── Community ────────────────────────────────────────────────────────────────

export function CommunityPanel() {
  const t = useTranslations('dashboard.home.community');
  const [state] = useLoad(() => fetchLeaderboard(5), 'community');

  if (state.status === 'error') return null;

  return (
    <Panel
      id="community-h"
      title={t('title')}
      action={
        <Link href="/leaderboard" className={LINK}>
          {t('leaderboard')}
        </Link>
      }
    >
      {state.status === 'loading' ? <Skeleton rows={4} /> : null}
      {state.status === 'ready' && state.data.results.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : null}
      {state.status === 'ready' && state.data.results.length > 0 ? (
        <ol className="-my-1.5 divide-y">
          {state.data.results.map((u) => (
            <li key={u.user_id} className="flex items-center gap-3 py-2.5">
              <span className="w-6 text-right font-serif text-lg tabular-nums text-muted-foreground">{u.rank}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{u.full_name || u.username}</span>
                <span className="text-xs text-muted-foreground">{t('records', { count: u.entities })}</span>
              </span>
              <span className="text-sm tabular-nums text-foreground">{t('score', { score: u.score })}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </Panel>
  );
}
