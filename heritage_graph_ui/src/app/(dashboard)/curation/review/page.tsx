'use client';

import { useFormat } from '@/hooks/use-format';
import { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  User, Calendar, FileText, RefreshCw, Search, Eye, CheckCircle,
  XCircle, AlertTriangle, Clock, Flag, Scale,
} from 'lucide-react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { IconSparkles } from '@tabler/icons-react';
import { fadeInUp, staggerContainer, scaleIn, glassCard } from '@/lib/design';
import { useUserRoles } from '@/hooks/use-user-roles';
import { AccessDenied } from '@/components/access-denied';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/api-base';
import { ListPager } from '@/components/list-pager';
import { ListError, ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { usePagedList } from '@/hooks/use-paged-list';

interface UserInfo { id: number; username: string; email: string; first_name: string; last_name: string; }
interface Revision { revision_id: string; revision_number: number; data: Record<string, unknown>; created_by: UserInfo; created_at: string; }
interface TriageBreakdown {
  age_norm: number;
  flags_norm: number;
  conflict_boost: number;
  source_penalty: number;
  weights: Record<string, number>;
  days_in_review: number;
  unresolved_flag_count: number;
  has_contradiction: boolean;
  worst_tier_label: string;
  worst_source_type: string | null;
}

interface Contribution {
  entity_id: string; name: string; description: string; category: string;
  status: 'draft' | 'pending_review' | 'accepted' | 'rejected' | 'pending_revision';
  contributor: UserInfo; created_at: string; current_revision: Revision | null;
  latest_revision: Revision | null; activity_count: number; flag_count: number;
  has_conflicts: boolean; days_in_review: number;
  triage_priority?: number;
  triage_breakdown?: TriageBreakdown;
  worst_source_tier?: string;
  worst_source_type?: string | null;
}
interface ContributionsResponse { count: number; next: string | null; previous: string | null; results: Contribution[]; }
interface QueueCounts { new_claims: number; conflicts: number; flagged: number; expiring: number; total: number; }
type QueueTab = 'all' | 'new_claims' | 'conflicts' | 'flagged' | 'expiring';
type CategoryType = 'all' | 'monument' | 'artifact' | 'ritual' | 'festival' | 'tradition' | 'document' | 'other';

export default function ReviewQueuePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-muted-foreground">Loading queue…</div>}>
      <ReviewQueuePageInner />
    </Suspense>
  );
}

function ReviewQueuePageInner() {
  const { date } = useFormat();
  const { data: session } = useSession();
  const { isReviewer, isModerator, isLoading: rolesLoading } = useUserRoles();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const API_BASE = useMemo(() => getPublicApiUrl(), []);
  // Everything but the search text lives in the URL, so a queue view can be shared.
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    pageSize: 10,
    filters: {
      queue_type: 'all',
      category: 'all',
      ordering: '-triage_priority',
      stale_days: '',
      contradictions_only: '',
      min_worst_source_rank: '',
      my_domain: '',
    },
  });
  const activeTab = filters.queue_type as QueueTab;
  const selectedCategory = filters.category as CategoryType;
  const { ordering, stale_days: appliedStaleDays, min_worst_source_rank: appliedRank } = filters;
  const contradictionsOnly = filters.contradictions_only === 'true';
  const myDomainOnly = filters.my_domain === 'true';
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [queueCounts, setQueueCounts] = useState<QueueCounts>({ new_claims: 0, conflicts: 0, flagged: 0, expiring: 0, total: 0 });

  // Typed values are applied when the field loses focus.
  const [staleDays, setStaleDays] = useState(appliedStaleDays);
  const [minWorstSourceRank, setMinWorstSourceRank] = useState(appliedRank);
  useEffect(() => setStaleDays(appliedStaleDays), [appliedStaleDays]);
  useEffect(() => setMinWorstSourceRank(appliedRank), [appliedRank]);

  const categoryOptions: { value: CategoryType; label: string }[] = [
    { value: 'all', label: 'All Categories' }, { value: 'monument', label: 'Monument' },
    { value: 'artifact', label: 'Artifact' }, { value: 'ritual', label: 'Ritual' },
    { value: 'festival', label: 'Festival' }, { value: 'tradition', label: 'Tradition' },
    { value: 'document', label: 'Document' }, { value: 'other', label: 'Other' },
  ];

  const getHeaders = useCallback(() => {
    const token = (session as unknown as Record<string, unknown>)?.accessToken as string | undefined;
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  }, [session]);

  const fetchQueueCounts = useCallback(async () => {
    try {
      const counts = await apiFetchJson<QueueCounts>(
        `${API_BASE}/data/api/review-queue/queue_counts/`,
        { headers: getHeaders() }
      );
      setQueueCounts(counts);
    } catch {
      /* counts are supplementary */
    }
  }, [getHeaders]);

  const load = useCallback(() => {
    if (!API_BASE) return Promise.reject(new Error('API URL is not configured (NEXT_PUBLIC_API_URL).'));
    const qs = new URLSearchParams({ page: String(page), limit: String(pageSize), ordering });
    if (activeTab !== 'all') qs.set('queue_type', activeTab);
    if (selectedCategory !== 'all') qs.set('category', selectedCategory);
    if (appliedSearch) qs.set('search', appliedSearch);
    if (appliedStaleDays) qs.set('stale_days', appliedStaleDays);
    if (contradictionsOnly) qs.set('contradictions_only', 'true');
    if (appliedRank) qs.set('min_worst_source_rank', appliedRank);
    if (myDomainOnly) qs.set('my_domain', 'true');
    return apiFetchJson<ContributionsResponse>(`${API_BASE}/data/api/review-queue/?${qs}`, { headers: getHeaders() });
  }, [API_BASE, getHeaders, page, pageSize, activeTab, selectedCategory, appliedSearch, ordering, appliedStaleDays, contradictionsOnly, appliedRank, myDomainOnly]);
  const allowed = Boolean(session) && isReviewer;
  const { rows: contributions, total, loading, error, reload } = usePagedList(allowed ? load : null);

  useEffect(() => {
    if (allowed) void fetchQueueCounts();
  }, [allowed, fetchQueueCounts]);

  const handleTabChange = (queue_type: string) => setFilters({ queue_type });
  const handleCategoryChange = (category: string) => setFilters({ category });
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchQuery.trim());
    setPage(1, { replace: true });
  };
  const handleRefresh = () => {
    void reload();
    void fetchQueueCounts();
  };
  const handleOpenReview = (c: Contribution) => { router.push(`/curation/review/${c.entity_id}`); };

  const copyShareLink = () => {
    if (appliedSearch.trim()) {
      toast.message('Search is active — share link omits search text for privacy. Copy anyway?', {
        action: {
          label: 'Copy',
          onClick: () => {
            const q = new URLSearchParams();
            q.set('queue_type', activeTab);
            q.set('ordering', ordering);
            if (staleDays) q.set('stale_days', staleDays);
            if (contradictionsOnly) q.set('contradictions_only', 'true');
            if (minWorstSourceRank) q.set('min_worst_source_rank', minWorstSourceRank);
            if (myDomainOnly) q.set('my_domain', 'true');
            void navigator.clipboard.writeText(`${window.location.origin}${pathname}?${q.toString()}`);
            toast.success('Link copied');
          },
        },
      });
      return;
    }
    const q = new URLSearchParams(searchParams.toString());
    q.delete('search');
    void navigator.clipboard.writeText(`${window.location.origin}${pathname}?${q.toString()}`);
    toast.success('Share link copied');
  };

  const getCategoryBadge = (category: string) => {
    const colors: Record<string, string> = {
      monument: 'bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary',
      artifact: 'bg-success/10 text-success',
      ritual: 'bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary',
      festival: 'bg-warning-soft text-warning',
      tradition: 'bg-destructive/10 text-destructive',
      document: 'bg-warning-soft text-warning',
      other: 'bg-muted text-foreground',
    };
    return <Badge variant="secondary" className={colors[category] || colors.other}>{category.charAt(0).toUpperCase() + category.slice(1)}</Badge>;
  };
  const formatDate = (d: string) => date(d, { year: 'numeric', month: 'short', day: 'numeric' });
  const formatUserName = (u: UserInfo) => `${u.first_name} ${u.last_name}`.trim() || u.username;
  const getRevisionInfo = (c: Contribution) => c.latest_revision ? `Rev. ${c.latest_revision.revision_number}` : '—';

  if (rolesLoading) {
    return (
      <div className="p-8 text-center text-muted-foreground">Checking reviewer access…</div>
    );
  }
  if (!isReviewer) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <TooltipProvider>

      <div className="space-y-6">
        {/* ── Hero Header ── */}
        <motion.div initial="hidden" animate="show" variants={staggerContainer} className={`relative overflow-hidden ${glassCard} p-8`}>
          <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
          <motion.div variants={fadeInUp} className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
                <IconSparkles className="w-4 h-4" /> Epistemic Review
              </div>
              <h1 className="text-3xl font-black text-hero-foreground">
                Review <span className="text-hero-foreground/90">Queue</span>
              </h1>
              <p className="text-hero-foreground/90 max-w-lg">
                Evaluate claims, resolve conflicts, maintain provenance. Prefer this queue for
                source-tier triage — use{" "}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-hero-foreground"
                  onClick={() => router.push("/curation/contributions")}
                >
                  Curation Queues
                </button>{" "}
                only for quick bulk accept/reject.
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button onClick={() => router.push('/curation/dashboard')} variant="outline" className="bg-transparent border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/20">Dashboard</Button>
              {(isModerator || isReviewer) && (
                <Button onClick={() => router.push('/curation/schema-extensions')} variant="outline" className="bg-transparent border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/20">
                  Schema extensions
                </Button>
              )}
              <Button onClick={handleRefresh} variant="outline" className="bg-transparent border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/20 gap-2"><RefreshCw className="h-4 w-4" /> Refresh</Button>
            </div>
          </motion.div>
        </motion.div>

        {/* Queue Triage Tabs */}
        <motion.div initial="hidden" animate="show" variants={fadeInUp}>
          <Tabs value={activeTab} onValueChange={handleTabChange}>
            <TabsList className="grid w-full grid-cols-5 bg-muted border border-primary/30 p-1">
              <TabsTrigger value="all" className="gap-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <FileText className="h-4 w-4" /> All ({queueCounts.total})
              </TabsTrigger>
              <TabsTrigger value="new_claims" className="gap-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <CheckCircle className="h-4 w-4" /> New ({queueCounts.new_claims})
              </TabsTrigger>
              <TabsTrigger value="conflicts" className="gap-2 data-[state=active]:bg-warning data-[state=active]:text-background">
                <Scale className="h-4 w-4" /> Conflicts ({queueCounts.conflicts})
              </TabsTrigger>
              <TabsTrigger value="flagged" className="gap-2 data-[state=active]:bg-destructive data-[state=active]:text-destructive-foreground">
                <Flag className="h-4 w-4" /> Flagged ({queueCounts.flagged})
              </TabsTrigger>
              <TabsTrigger value="expiring" className="gap-2 data-[state=active]:bg-warning data-[state=active]:text-background">
                <Clock className="h-4 w-4" /> Expiring ({queueCounts.expiring})
              </TabsTrigger>
            </TabsList>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-4 mt-4">
              <div className="flex-1">
                <form onSubmit={handleSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-primary h-4 w-4" />
                    <Input placeholder="Search entities, contributors..." value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)} className="pl-10 border-primary/30" />
                  </div>
                  <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90">Search</Button>
                </form>
              </div>
              <Select value={selectedCategory} onValueChange={handleCategoryChange}>
                <SelectTrigger className="w-48 border-primary/30"><SelectValue placeholder="Category" /></SelectTrigger>
                <SelectContent>{categoryOptions.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-3 mt-4 p-4 border border-primary/30 bg-muted">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Sort</Label>
                  <Select
                    value={ordering}
                    onValueChange={(v) => setFilters({ ordering: v })}
                  >
                    <SelectTrigger className="w-[200px] border-primary/30"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="-triage_priority">Triage priority (high first)</SelectItem>
                      <SelectItem value="triage_priority">Triage priority (low first)</SelectItem>
                      <SelectItem value="-created_at">Newest first</SelectItem>
                      <SelectItem value="created_at">Oldest first</SelectItem>
                      <SelectItem value="-updated_at">Recently updated</SelectItem>
                      <SelectItem value="updated_at">Least recently updated</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Stale (days in review ≥)</Label>
                  <Input
                    className="w-28 border-primary/30"
                    inputMode="numeric"
                    placeholder="e.g. 7"
                    value={staleDays}
                    onChange={(e) => setStaleDays(e.target.value.replace(/\D/g, ''))}
                    onBlur={() => staleDays !== appliedStaleDays && setFilters({ stale_days: staleDays })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Min worst source rank</Label>
                  <Input
                    className="w-28 border-primary/30"
                    inputMode="numeric"
                    placeholder="0–6"
                    value={minWorstSourceRank}
                    onChange={(e) => setMinWorstSourceRank(e.target.value.replace(/\D/g, ''))}
                    onBlur={() => minWorstSourceRank !== appliedRank && setFilters({ min_worst_source_rank: minWorstSourceRank })}
                  />
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <Switch
                    id="contradictions-only"
                    checked={contradictionsOnly}
                    onCheckedChange={(c) => setFilters({ contradictions_only: c ? 'true' : '' })}
                  />
                  <Label htmlFor="contradictions-only" className="text-sm cursor-pointer">Contradictions only</Label>
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <Switch
                    id="my-domain"
                    checked={myDomainOnly}
                    onCheckedChange={(c) => setFilters({ my_domain: c ? 'true' : '' })}
                  />
                  <Label htmlFor="my-domain" className="text-sm cursor-pointer">My domain only</Label>
                </div>
                <Button type="button" variant="outline" className="mt-5 border-primary/30" onClick={copyShareLink}>
                  Copy share link
                </Button>
              </div>
              {myDomainOnly && (
                <p className="text-xs text-muted-foreground">
                  &quot;My domain&quot; uses your reviewer profile expertise areas — each reviewer sees their own domain when opening a shared link.
                </p>
              )}
            </div>

            {['all', 'new_claims', 'conflicts', 'flagged', 'expiring'].map((tab) => (
              <TabsContent key={tab} value={tab}>
                <div className={`${glassCard} overflow-hidden`}>
                  <div className="p-6">
                    <h3 className="text-lg font-bold text-primary dark:text-primary mb-1">
                      {tab === 'all' && 'All Pending Items'}
                      {tab === 'new_claims' && 'New Claims — Awaiting First Review'}
                      {tab === 'conflicts' && 'Conflicts — Contradicting Existing Assertions'}
                      {tab === 'flagged' && 'Flagged — Community-Reported Issues'}
                      {tab === 'expiring' && 'Expiring — Stale Reviews (14+ Days)'}
                    </h3>
                    <p className="text-sm text-primary dark:text-primary mb-4">
                      {tab === 'conflicts' && 'Highest priority — assertions where reconciliation_status is unresolved.'}
                      {tab === 'flagged' && 'Questionable source, suspected duplicate, sensitive content.'}
                      {tab === 'expiring' && 'Items approaching review timeout — act before they stall.'}
                    </p>
                  </div>
                  <div className="px-6 pb-6">
                    {error ? (
                      <ListError
                        message={getApiErrorMessage(error, 'Could not load the review queue.')}
                        onRetry={handleRefresh}
                      />
                    ) : contributions === null ? (
                      <ListSkeleton rows={6} />
                    ) : contributions.length === 0 ? (
                      <div className="text-center py-12">
                        <CheckCircle className="h-12 w-12 text-success mx-auto mb-4" />
                        <h3 className="font-semibold text-lg mb-2 text-primary dark:text-primary">Queue is clear!</h3>
                        <p className="text-primary dark:text-primary">No items need review in this category.</p>
                      </div>
                    ) : (
                      <div id="review-queue" className="space-y-3">
                        {contributions.map((c) => (
                          <QueueRow key={c.entity_id} contribution={c} onReview={handleOpenReview}
                            getCategoryBadge={getCategoryBadge} formatDate={formatDate}
                            formatUserName={formatUserName} getRevisionInfo={getRevisionInfo} />
                        ))}
                      </div>
                    )}
                    <ListPager
                      page={page}
                      pageSize={pageSize}
                      total={total}
                      onPage={setPage}
                      onPageSize={setPageSize}
                      listId="review-queue"
                      busy={loading}
                    />
                  </div>
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </motion.div>
      </div>
    </TooltipProvider>
  );
}

function QueueRow({ contribution, onReview, getCategoryBadge, formatDate, formatUserName, getRevisionInfo }: {
  contribution: Contribution; onReview: (c: Contribution) => void;
  getCategoryBadge: (cat: string) => React.ReactNode; formatDate: (d: string) => string;
  formatUserName: (u: UserInfo) => string; getRevisionInfo: (c: Contribution) => string;
}) {
  return (
    <div className={`border border-primary/30 p-4 hover:bg-primary/10 transition-all duration-300 cursor-pointer group ${
      contribution.has_conflicts ? 'border-l-4 border-l-amber-500' : ''
    } ${contribution.days_in_review > 14 ? 'border-l-4 border-l-red-500' : ''}`}
      onClick={() => onReview(contribution)}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            {getCategoryBadge(contribution.category)}
            <span className="font-semibold text-base truncate text-primary dark:text-primary group-hover:underline transition-all duration-300">{contribution.name}</span>
            {contribution.has_conflicts && (
              <Tooltip><TooltipTrigger>
                <Badge variant="destructive" className="flex items-center gap-1 text-xs"><AlertTriangle className="h-3 w-3" /> Conflict</Badge>
              </TooltipTrigger><TooltipContent>Contradicts an existing accepted claim</TooltipContent></Tooltip>
            )}
            {contribution.flag_count > 0 && !contribution.has_conflicts && (
              <Badge variant="outline" className="flex items-center gap-1 text-xs text-warning border-warning/30">
                <Flag className="h-3 w-3" /> {contribution.flag_count} flag{contribution.flag_count > 1 ? 's' : ''}
              </Badge>
            )}
            {contribution.days_in_review > 14 && (
              <Badge variant="outline" className="flex items-center gap-1 text-xs text-destructive border-destructive/30">
                <Clock className="h-3 w-3" /> {contribution.days_in_review}d in review
              </Badge>
            )}
            {typeof contribution.triage_priority === 'number' && (
              <Tooltip>
                <TooltipTrigger>
                  <Badge variant="secondary" className="text-xs">Triage {contribution.triage_priority}</Badge>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-xs">
                  {contribution.worst_source_tier && (
                    <span>Source tier: {contribution.worst_source_tier}</span>
                  )}
                  {contribution.triage_breakdown && (
                    <pre className="mt-1 whitespace-pre-wrap text-[10px] opacity-90">
                      {JSON.stringify(contribution.triage_breakdown.weights, null, 0)}
                    </pre>
                  )}
                </TooltipContent>
              </Tooltip>
            )}
            {contribution.worst_source_tier && (
              <Badge variant="outline" className="text-xs capitalize">{contribution.worst_source_tier}</Badge>
            )}
          </div>
          {contribution.description && <p className="text-sm text-primary dark:text-primary line-clamp-1">{contribution.description}</p>}
          <div className="flex items-center gap-4 text-xs text-primary dark:text-primary flex-wrap">
            <span className="flex items-center gap-1"><User className="h-3 w-3" />{formatUserName(contribution.contributor)} (@{contribution.contributor.username})</span>
            <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(contribution.created_at)}</span>
            <span>{getRevisionInfo(contribution)}</span>
            <span>{contribution.activity_count} activities</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" onClick={(e) => { e.stopPropagation(); onReview(contribution); }}
            className="bg-gradient-to-r from-hero-from to-hero-to text-hero-foreground hover:from-hero-from hover:to-hero-to gap-1">
            <Eye className="h-4 w-4" /> Review
          </Button>
        </div>
      </div>
    </div>
  );
}
