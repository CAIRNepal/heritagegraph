/**
 * Data behind the dashboard. Every figure on that page comes from one of these
 * calls; nothing is computed from guesses or shown as a placeholder number.
 *
 * Public (no account): the published catalogue counts, recently published
 * records and the contributor leaderboard. Personal (bearer token): your
 * records, your monthly figures, your progression, your notifications and,
 * for reviewers, the size of the review queue.
 */

import { apiFetchJson, apiUrl } from '@/lib/api-client';
import { apiUserInfoPath, cidocApiPath, dataApiPath } from '@/lib/api-paths';
import { LANDING_CATEGORIES, type LandingCategory } from '@/lib/landing-routes';
import { fetchPublicRecords, type FeaturedRow } from '@/lib/landing-api';

// ── Shapes (only the fields the dashboard reads) ─────────────────────────────

export interface CatalogueSummary {
  total: number;
  counts: Partial<Record<LandingCategory, number>>;
}

export interface CommunityStats {
  total_contributors: number;
  total_entities: number;
  total_reviews: number;
}

export interface LeaderboardEntry {
  user_id: string;
  username: string;
  full_name: string;
  score: number;
  entities: number;
  accepted_entities: number;
  reviews: number;
  rank: number;
}

export interface Leaderboard {
  stats: CommunityStats;
  results: LeaderboardEntry[];
}

export type RecordStatus =
  | 'draft'
  | 'pending_review'
  | 'pending_revision'
  | 'accepted'
  | 'merged'
  | 'rejected'
  | 'superseded';

export interface MyRecord {
  entity_id: string;
  name: string;
  category: string;
  status: RecordStatus | string;
  created_at: string;
  updated_at: string;
}

export interface MyRecords {
  count: number;
  results: MyRecord[];
}

export interface MonthlyStats {
  total_submissions: number;
  submissions_this_month: number;
  submissions_last_month: number;
  total_reviewed: number;
  accepted_count: number;
  approval_rate: number | null;
  contributor_rank: number | null;
}

export interface ProgressTrack {
  id: string;
  points: number;
  nextTierPoints: number;
  percentage: number;
}

export interface Progress {
  tier: string;
  rank: number;
  totalPoints: number;
  tracks: ProgressTrack[];
  nextMilestone?: string;
  progressPercent: number;
}

export interface NotificationRow {
  notification_id: string;
  message: string;
  is_read: boolean;
  link: string | null;
  created_at: string;
}

export interface UserInfo {
  is_staff: boolean;
  reviewer_role: unknown;
}

// ── Fetchers ─────────────────────────────────────────────────────────────────

function authHeaders(token: string): HeadersInit {
  return { Accept: 'application/json', Authorization: `Bearer ${token}` };
}

export async function fetchCatalogueSummary(): Promise<CatalogueSummary> {
  const body = await apiFetchJson<{ total?: number; counts?: CatalogueSummary['counts'] }>(
    cidocApiPath('public', 'records') + '/?page_size=1',
  );
  if (typeof body.total !== 'number' || !body.counts) throw new Error('catalogue response had no counts');
  return { total: body.total, counts: body.counts };
}

export async function fetchRecentlyPublished(limit = 6): Promise<FeaturedRow[]> {
  return fetchPublicRecords({ limit, sort: 'recent' });
}

export async function fetchLeaderboard(pageSize = 5): Promise<Leaderboard> {
  const body = await apiFetchJson<Partial<Leaderboard>>(apiUrl(`/data/leaderboard/?page_size=${pageSize}`));
  if (!body.stats || !Array.isArray(body.results)) throw new Error('leaderboard response was incomplete');
  return { stats: body.stats, results: body.results };
}

/** True when the RDF store answers; the graph-statistics panel is shown only then. */
export async function fetchGraphStoreAvailable(): Promise<boolean> {
  try {
    await apiFetchJson(cidocApiPath('kg', 'stats') + '/');
    return true;
  } catch {
    return false;
  }
}

export async function fetchMyRecords(token: string, pageSize = 100): Promise<MyRecords> {
  const body = await apiFetchJson<Partial<MyRecords>>(
    apiUrl(`/data/api/cultural-entities/my_contributions/?page_size=${pageSize}`),
    { headers: authHeaders(token) },
  );
  return { count: body.count ?? 0, results: body.results ?? [] };
}

export async function fetchMonthlyStats(token: string): Promise<MonthlyStats> {
  return apiFetchJson<MonthlyStats>(apiUrl('/data/api/user-stats/'), { headers: authHeaders(token) });
}

export async function fetchProgress(token: string): Promise<Progress | null> {
  const body = await apiFetchJson<{ user_progress?: Progress | null }>(apiUrl('/data/api/progression/'), {
    headers: authHeaders(token),
  });
  return body.user_progress ?? null;
}

export async function fetchNotifications(token: string, pageSize = 5): Promise<NotificationRow[]> {
  const body = await apiFetchJson<{ results?: NotificationRow[] }>(
    dataApiPath('notifications') + `/?page_size=${pageSize}`,
    { headers: authHeaders(token) },
  );
  return (body.results ?? []).slice(0, pageSize);
}

export async function fetchUserInfo(token: string): Promise<UserInfo> {
  return apiFetchJson<UserInfo>(apiUserInfoPath(), { headers: authHeaders(token) });
}

/** Items waiting in the review queue, or null when this account cannot see the queue. */
export async function fetchReviewQueueSize(token: string): Promise<number | null> {
  try {
    const body = await apiFetchJson<{ count?: number }>(dataApiPath('review-queue') + '/?page_size=1', {
      headers: authHeaders(token),
    });
    return typeof body.count === 'number' ? body.count : null;
  } catch {
    return null;
  }
}

// ── Pure helpers (tested) ────────────────────────────────────────────────────

export interface CategoryRow {
  category: LandingCategory;
  count: number;
  /** Share of all published records, 0–100. */
  share: number;
  /** Bar length relative to the largest category, 0–100. */
  barPercent: number;
}

/**
 * Catalogue categories ranked largest first, with their share of the whole and
 * a bar length scaled to the largest category. Empty categories come last, so
 * the page can list them as gaps rather than as zero-length bars.
 */
export function categoryRows(summary: CatalogueSummary): CategoryRow[] {
  const max = Math.max(0, ...LANDING_CATEGORIES.map((c) => summary.counts[c] ?? 0));
  return LANDING_CATEGORIES.map((category) => {
    const count = summary.counts[category] ?? 0;
    return {
      category,
      count,
      share: summary.total > 0 ? (count / summary.total) * 100 : 0,
      barPercent: max > 0 ? (count / max) * 100 : 0,
    };
  }).sort((a, b) => b.count - a.count);
}

/** The status groups shown on the dashboard, in reading order. */
export const STATUS_GROUPS = ['pending', 'revise', 'accepted', 'draft', 'rejected'] as const;
export type StatusGroup = (typeof STATUS_GROUPS)[number];

export function statusGroup(status: string): StatusGroup | null {
  switch (status) {
    case 'pending_review':
      return 'pending';
    case 'pending_revision':
      return 'revise';
    case 'accepted':
    case 'merged':
      return 'accepted';
    case 'draft':
      return 'draft';
    case 'rejected':
      return 'rejected';
    default:
      return null; // superseded and unknown states are not counted
  }
}

/** How many of the given records sit in each status group. */
export function countByStatus(records: readonly MyRecord[]): Record<StatusGroup, number> {
  const counts: Record<StatusGroup, number> = { pending: 0, revise: 0, accepted: 0, draft: 0, rejected: 0 };
  for (const r of records) {
    const g = statusGroup(r.status);
    if (g) counts[g] += 1;
  }
  return counts;
}

/** Newest first by last update. */
export function latestRecords(records: readonly MyRecord[], n: number): MyRecord[] {
  return [...records].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).slice(0, n);
}
