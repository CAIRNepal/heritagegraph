'use client';

import { useFormat } from '@/hooks/use-format';
import { formatDate } from '@/lib/format';
import { getPublicApiUrl } from '@/lib/api-base';
import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  CheckCircle, XCircle, Edit, Send, MessageSquare, ArrowUpRight,
  RotateCcw, Flag, Scale, RefreshCw, Calendar, Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { IconSparkles } from '@tabler/icons-react';
import { fadeInUp, staggerContainer, glassCard } from '@/lib/design';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

interface UserInfo { id: number; username: string; email: string; first_name: string; last_name: string; }
interface ActivityItem {
  activity_id: string;
  /** null for system steps on a dataset (validation, queueing, import). */
  user: UserInfo | null;
  activity_type: string; comment: string | null;
  created_at: string; entity_name?: string; entity_category?: string; entity_status?: string;
  /** 'dataset' for dataset-upload history; absent for entity activity. */
  kind?: 'dataset';
  submission_id?: string;
  dataset_status_label?: string;
  contributor?: string;
}
interface APIResponse { count: number; next: string | null; previous: string | null; results: ActivityItem[]; }

/** Activity types the dataset feed can answer; the others only exist on entity records. */
const DATASET_TYPES = new Set(['submitted', 'accepted', 'rejected', 'flagged']);

const API = getPublicApiUrl();

const ACTIVITY_TYPES = [
  { value: 'all', label: 'All Types' }, { value: 'submitted', label: 'Submitted' },
  { value: 'accepted', label: 'Accepted' }, { value: 'rejected', label: 'Rejected' },
  { value: 'revised', label: 'Revised' }, { value: 'commented', label: 'Commented' },
  { value: 'escalated', label: 'Escalated' }, { value: 'changes_requested', label: 'Changes Requested' },
  { value: 'flagged', label: 'Flagged' }, { value: 'conflict_resolved', label: 'Conflict Resolved' },
];

const ICON_MAP: Record<string, { icon: typeof CheckCircle; cls: string; bg: string }> = {
  submitted:         { icon: Send,          cls: 'text-primary',    bg: 'bg-primary/10 dark:bg-primary/10' },
  accepted:          { icon: CheckCircle,   cls: 'text-success',  bg: 'bg-success/10' },
  rejected:          { icon: XCircle,       cls: 'text-destructive',    bg: 'bg-destructive/10' },
  revised:           { icon: Edit,          cls: 'text-primary', bg: 'bg-primary/10 dark:bg-primary/10' },
  commented:         { icon: MessageSquare, cls: 'text-warning',  bg: 'bg-warning-soft' },
  escalated:         { icon: ArrowUpRight,  cls: 'text-warning', bg: 'bg-warning-soft' },
  changes_requested: { icon: RotateCcw,     cls: 'text-primary', bg: 'bg-primary/10 dark:bg-primary/10' },
  flagged:           { icon: Flag,          cls: 'text-destructive',   bg: 'bg-destructive/10' },
  conflict_resolved: { icon: Scale,         cls: 'text-primary',   bg: 'bg-primary/10' },
};

function relativeTime(d: string, locale: string) {
  const secs = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  return formatDate(locale, d, { month: 'short', day: 'numeric', year: 'numeric' });
}
function fullName(u: UserInfo | null) {
  return u ? `${u.first_name} ${u.last_name}`.trim() || u.username : 'HeritageGraph';
}
function datasetVerb(a: ActivityItem) {
  const label = a.dataset_status_label ?? '';
  switch (a.activity_type) {
    case 'rejected': return 'rejected the dataset';
    case 'flagged': return label === 'Import failed' ? 'could not import the dataset' : 'found problems in the dataset';
    case 'accepted': return label === 'Imported' ? 'imported the dataset' : 'approved the dataset';
    default: return label === 'Waiting for review' ? 'queued for review the dataset' : 'uploaded the dataset';
  }
}
function actionVerb(type: string) {
  const map: Record<string, string> = {
    submitted: 'submitted', accepted: 'accepted', rejected: 'rejected', revised: 'suggested revisions to',
    commented: 'commented on', escalated: 'escalated', changes_requested: 'requested changes to',
    flagged: 'flagged', conflict_resolved: 'resolved conflicts on',
  };
  return map[type] || type;
}

export default function ActivityLogPage() {
  const { date, number, locale } = useFormat();
  const { data: session } = useSession();
  const router = useRouter();
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [actType, setActType] = useState('all');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const perPage = 50;

  const headers = useCallback(() => {
    const h: HeadersInit = { 'Content-Type': 'application/json' };
    const t = (session as any)?.accessToken;
    if (t) h['Authorization'] = `Bearer ${t}`;
    return h;
  }, [session]);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError(null);
    try {
      // Two feeds: activity on records, and the history of uploaded datasets. Both use
      // limit/offset pagination, so to merge them correctly each is asked for its first
      // page * perPage rows; the merged list is sorted and sliced to this page.
      const want = p * perPage;
      const ordering = sortDir === 'desc' ? '-created_at' : 'created_at';
      const entityQs = new URLSearchParams({ limit: String(want), offset: '0', ordering });
      if (actType !== 'all') entityQs.set('activity_type', actType);
      const datasetQs = new URLSearchParams({ limit: String(want), offset: '0' });
      if (actType !== 'all') datasetQs.set('type', actType);
      const wantDatasets = actType === 'all' || DATASET_TYPES.has(actType);

      const [entities, datasets] = await Promise.allSettled([
        apiFetchJson<APIResponse>(`${API}/data/api/activities/?${entityQs}`, { headers: headers() }),
        wantDatasets
          ? apiFetchJson<APIResponse>(`${API}/api/v1/data/dataset-submissions/activity/?${datasetQs}`, { headers: headers() })
          : Promise.resolve<APIResponse>({ count: 0, next: null, previous: null, results: [] }),
      ]);
      if (entities.status === 'rejected' && datasets.status === 'rejected') throw entities.reason;
      // One feed failing must not hide the other; say so instead of silently dropping rows.
      if (entities.status === 'rejected') toast.error('Record activity could not be loaded; showing dataset activity only.');
      if (datasets.status === 'rejected') toast.error('Dataset activity could not be loaded; showing record activity only.');

      const e = entities.status === 'fulfilled' ? entities.value : { count: 0, results: [] as ActivityItem[] };
      const d = datasets.status === 'fulfilled' ? datasets.value : { count: 0, results: [] as ActivityItem[] };
      const dir = sortDir === 'desc' ? -1 : 1;
      const merged = [...e.results, ...d.results].sort(
        (a, b) => dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
      );
      setActivities(merged.slice((p - 1) * perPage, p * perPage));
      setTotal(e.count + d.count);
    } catch (e) {
      const msg = getApiErrorMessage(e, 'Could not load the activity log.');
      setError(msg);
      toast.error(msg);
    } finally { setLoading(false); }
  }, [headers, actType, sortDir, perPage]);

  useEffect(() => {
    setPage(1);
  }, [session]);

  useEffect(() => {
    load(page);
  }, [load, page]);

  const grouped = activities.reduce<Record<string, ActivityItem[]>>((acc, a) => {
    const day = date(a.created_at, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    if (!acc[day]) acc[day] = [];
    acc[day].push(a);
    return acc;
  }, {});

  const totalPages = total > 0 ? Math.ceil(total / perPage) : 0;
  const rangeFrom = total > 0 ? (page - 1) * perPage + 1 : 0;
  const rangeTo = total > 0 ? Math.min(page * perPage, total) : 0;
  const canPrev = page > 1;
  const canNext = totalPages > 0 && page < totalPages;

  return (
    <>

      <div className="space-y-6">
        {/* ── Hero Header ── */}
        <motion.div initial="hidden" animate="show" variants={staggerContainer} className={`relative overflow-hidden ${glassCard} p-8`}>
          <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
          <motion.div variants={fadeInUp} className="relative z-10 space-y-2">
            <p className="text-sm text-hero-foreground/90">Curation / Activity</p>
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
              <IconSparkles className="w-4 h-4" /> Event Timeline
            </div>
            <h1 className="text-3xl font-black text-hero-foreground">
              Curation Event <span className="text-hero-foreground/90">Timeline</span>
            </h1>
            <p className="text-hero-foreground/90 max-w-2xl">
              All curation activity is logged and publicly available, establishing provenance of assertions and acknowledging the work of collaborators.
            </p>
          </motion.div>
        </motion.div>

        {/* Filter panel */}
        <motion.div initial="hidden" animate="show" variants={fadeInUp} className={`${glassCard} p-4`}>
          <div className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 flex gap-2">
              <Select value={actType} onValueChange={v => { setActType(v); setPage(1); }}>
                <SelectTrigger className="w-52 border-primary/30"><SelectValue placeholder="Activity Type" /></SelectTrigger>
                <SelectContent>{ACTIVITY_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={sortDir} onValueChange={v => { setSortDir(v as 'desc' | 'asc'); setPage(1); }}>
                <SelectTrigger className="w-40 border-primary/30"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="desc">Newest first</SelectItem>
                  <SelectItem value="asc">Oldest first</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" size="icon" className="h-9 w-9 border-primary/30 text-primary dark:text-primary" onClick={() => load(page)}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </motion.div>

        {/* Count */}
        <div className="flex items-center justify-between">
          <p className="text-sm text-primary dark:text-primary">
            {total > 0 ? `Showing ${rangeFrom}–${rangeTo} of ${number(total)}` : 'No results'}
            {totalPages > 0 ? ` · Page ${page} of ${totalPages}` : ''}
          </p>
          <Badge variant="outline" className="gap-1 border-primary/30 text-primary dark:text-primary">
            <Clock className="h-3 w-3" /> Timeline
          </Badge>
        </div>

        {/* Timeline */}
        {loading && activities.length === 0 ? (
          <div className="text-center py-20">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-primary/30 border-r-transparent" />
            <p className="mt-3 text-primary dark:text-primary">Loading activity…</p>
          </div>
        ) : error ? (
          <div className="text-center py-20">
            <p className="text-destructive mb-2">{error}</p>
            <Button onClick={() => load(page)} className="bg-primary text-primary-foreground hover:bg-primary/90">Retry</Button>
          </div>
        ) : activities.length === 0 ? (
          <div className={`${glassCard} text-center py-20 px-6`}>
            <Clock className="h-12 w-12 mx-auto mb-3 text-primary" />
            <h3 className="font-semibold mb-1 text-primary dark:text-primary">No activity yet</h3>
            <p className="text-sm text-primary dark:text-primary">Activity will appear here as contributions are submitted and reviewed.</p>
          </div>
        ) : (
          <motion.div initial="hidden" whileInView="show" viewport={{ once: true }} variants={staggerContainer} className="space-y-6">
            {Object.entries(grouped).map(([day, items]) => (
              <motion.div key={day} variants={fadeInUp}>
                <div className="flex items-center gap-3 mb-3">
                  <Calendar className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold text-primary dark:text-primary">{day}</h3>
                  <div className="flex-1 h-px bg-primary/10" />
                </div>
                <div className="relative ml-4 border-l-2 border-primary/30 pl-6 space-y-1">
                  {items.map((a) => {
                    const meta = ICON_MAP[a.activity_type] || { icon: Clock, cls: 'text-muted-foreground', bg: 'bg-muted' };
                    const Icon = meta.icon;
                    return (
                      <div key={a.activity_id} className="relative group">
                        <div className={`absolute -left-[33px] top-2 h-5 w-5 rounded-full ${meta.bg} flex items-center justify-center ring-2 ring-card`}>
                          <Icon className={`h-3 w-3 ${meta.cls}`} />
                        </div>
                        <div className="py-2 px-3 hover:bg-primary/10 transition-all duration-300">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm">
                                {a.user ? (
                                  <button onClick={() => router.push(`/users/${a.user!.username}`)}
                                    className="font-semibold text-primary dark:text-primary hover:underline transition-all duration-300">
                                    {fullName(a.user)}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-primary dark:text-primary">{fullName(null)}</span>
                                )}
                                <span className="text-primary dark:text-primary"> {a.kind === 'dataset' ? datasetVerb(a) : actionVerb(a.activity_type)} </span>
                                {a.entity_name && <span className="font-medium text-primary dark:text-primary">{a.entity_name}</span>}
                                {a.kind === 'dataset' && a.contributor && a.user?.username !== a.contributor && (
                                  <span className="text-muted-foreground"> by {a.contributor}</span>
                                )}
                              </p>
                              {a.comment && <p className="text-sm text-primary dark:text-primary mt-0.5 line-clamp-2 italic">&ldquo;{a.comment}&rdquo;</p>}
                              {a.entity_category && (
                                <div className="flex items-center gap-2 mt-1">
                                  <Badge variant="outline" className="text-[10px] border-primary/30">{a.entity_category}</Badge>
                                  {a.entity_status && <Badge variant="secondary" className="text-[10px]">{a.entity_status}</Badge>}
                                  {a.kind === 'dataset' && a.submission_id && (
                                    <button type="button" onClick={() => router.push(a.contributor === (session?.user as { username?: string } | undefined)?.username ? `/contribute/dataset/${a.submission_id}` : `/moderation/${a.submission_id}`)}
                                      className="text-[11px] text-primary underline underline-offset-2 hover:no-underline">
                                      Open dataset
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                            <span className="text-xs text-primary dark:text-primary whitespace-nowrap mt-0.5">{relativeTime(a.created_at, locale)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            ))}
            {totalPages > 1 && (
              <Pagination className="pt-4">
                <PaginationContent className="mx-auto">
                  <PaginationItem>
                    <PaginationPrevious
                      href="#"
                      onClick={e => {
                        e.preventDefault();
                        if (canPrev) setPage(p => p - 1);
                      }}
                      className={!canPrev ? 'pointer-events-none opacity-40' : undefined}
                    />
                  </PaginationItem>
                  <PaginationItem>
                    <PaginationNext
                      href="#"
                      onClick={e => {
                        e.preventDefault();
                        if (canNext) setPage(p => p + 1);
                      }}
                      className={!canNext ? 'pointer-events-none opacity-40' : undefined}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </motion.div>
        )}
      </div>
    </>
  );
}
