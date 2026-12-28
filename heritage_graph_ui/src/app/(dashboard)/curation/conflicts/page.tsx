'use client';

import { useFormat } from '@/hooks/use-format';
import { getPublicApiUrl } from '@/lib/api-base';
import { useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, ArrowLeft, Scale, Eye, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { IconSparkles } from '@tabler/icons-react';
import { fadeInUp, staggerContainer, scaleIn, glassCard } from '@/lib/design';
import { useUserRoles } from '@/hooks/use-user-roles';
import { AccessDenied } from '@/components/access-denied';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { ListPager } from '@/components/list-pager';
import { ListError, ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { usePagedList } from '@/hooks/use-paged-list';

interface UserInfo { id: number; username: string; email: string; first_name: string; last_name: string; }
interface Contribution {
  entity_id: string; name: string; description: string; category: string; status: string;
  contributor: UserInfo; created_at: string; has_conflicts: boolean; flag_count: number; days_in_review: number;
}
interface ContributionsResponse { count: number; results: Contribution[]; }

const API_BASE = getPublicApiUrl();

export default function ConflictsPage() {
  const { date } = useFormat();
  const { data: session } = useSession();
  const { isReviewer } = useUserRoles();
  const router = useRouter();
  const { page, pageSize, setPage, setPageSize } = useListState();

  const getHeaders = useCallback(() => {
    const token = (session as unknown as Record<string, unknown>)?.accessToken as string | undefined;
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  }, [session]);

  const load = useCallback(
    () =>
      apiFetchJson<ContributionsResponse>(
        `${API_BASE}/data/api/review-queue/?queue_type=conflicts&page=${page}&limit=${pageSize}`,
        { headers: getHeaders() },
      ),
    [getHeaders, page, pageSize],
  );
  const { rows: conflicts, total, loading, error, reload } = usePagedList(session && isReviewer ? load : null);

  // Every hook above runs unconditionally; the access gate returns only
  // after them so hook order is stable across renders.
  if (!isReviewer) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }


  return (
    <>

      <div className="space-y-6">
        {/* ── Hero Header ── */}
        <motion.div initial="hidden" animate="show" variants={staggerContainer} className={`relative overflow-hidden ${glassCard} p-8`}>
          <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
          <motion.div variants={fadeInUp} className="relative z-10">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="sm" onClick={() => router.push('/curation/review')} className="text-hero-foreground/80 hover:text-hero-foreground hover:bg-hero-foreground/20">
                <ArrowLeft className="h-4 w-4 mr-1" /> Back to Queue
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
                <Scale className="w-4 h-4" /> Highest Priority
              </div>
              <h1 className="text-3xl font-black text-hero-foreground">
                Conflict <span className="text-hero-foreground/90">Resolution</span>
              </h1>
              <p className="text-hero-foreground/90 max-w-2xl">
                Assertions that contradict existing accepted claims — highest priority for review.
              </p>
            </div>
            <div className="mt-4">
              <Button onClick={() => void reload()} disabled={loading} variant="outline" className="bg-transparent border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/20 gap-2">
                <RefreshCw className="h-4 w-4" /> Refresh
              </Button>
            </div>
          </motion.div>
        </motion.div>

        {/* Conflict explanation card */}
        <motion.div initial="hidden" animate="show" variants={fadeInUp} className={`${glassCard} border-warning/30 bg-warning-soft`}>
          <div className="p-6">
            <div className="flex gap-3">
              <AlertTriangle className="h-5 w-5 text-warning-on-soft shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <p className="font-medium text-warning-on-soft">What are conflicts?</p>
                <p className="text-warning-on-soft">
                  A conflict occurs when a new submission asserts a value for a property that contradicts an existing accepted assertion. For example, two different construction dates for the same temple. These require careful epistemic judgment — the reviewer must decide whether the new claim refines, supersedes, or genuinely contradicts the existing record.
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Conflicts list */}
        {error ? (
          <ListError message={getApiErrorMessage(error, 'Could not load conflicts.')} onRetry={() => void reload()} />
        ) : conflicts === null ? (
          <ListSkeleton />
        ) : conflicts.length === 0 ? (
          <motion.div initial="hidden" animate="show" variants={scaleIn} className={`${glassCard} py-12 px-6 text-center`}>
            <Scale className="h-12 w-12 text-success mx-auto mb-4" />
            <h3 className="font-semibold text-lg mb-2 text-primary dark:text-primary">No Unresolved Conflicts</h3>
            <p className="text-primary dark:text-primary">All assertion conflicts have been resolved. Great work!</p>
          </motion.div>
        ) : (
          <motion.div id="conflict-list" key={page} initial="hidden" animate="show" variants={staggerContainer} className="space-y-4">
            {conflicts.map((conflict) => (
              <motion.div key={conflict.entity_id} variants={scaleIn} className="group">
                <div className={`${glassCard} border-l-4 border-l-amber-500 hover:bg-muted transition-all duration-500 cursor-pointer overflow-hidden`}
                  onClick={() => router.push(`/curation/review/${conflict.entity_id}`)}>
                  <div className="p-6">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <AlertTriangle className="h-4 w-4 text-warning" />
                          <Badge variant="secondary" className="capitalize bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary">{conflict.category}</Badge>
                          <span className="font-semibold text-lg text-primary dark:text-primary">{conflict.name}</span>
                        </div>
                        {conflict.description && <p className="text-sm text-primary dark:text-primary line-clamp-2">{conflict.description}</p>}
                        <div className="flex items-center gap-4 text-xs text-primary dark:text-primary">
                          <span>Submitted by @{conflict.contributor.username}</span>
                          <span>{date(conflict.created_at)}</span>
                          <span>{conflict.days_in_review} days in review</span>
                          <Badge variant="destructive" className="text-[10px]">Conflict</Badge>
                        </div>
                      </div>
                      <Button size="sm" onClick={(e) => { e.stopPropagation(); router.push(`/curation/review/${conflict.entity_id}`); }}
                        className="bg-gradient-to-r from-hero-from to-hero-to text-hero-foreground hover:from-hero-from hover:to-hero-to gap-1">
                        <Eye className="h-4 w-4" /> Resolve
                      </Button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
        <ListPager
          page={page}
          pageSize={pageSize}
          total={total}
          onPage={setPage}
          onPageSize={setPageSize}
          listId="conflict-list"
          busy={loading}
        />
      </div>
    </>
  );
}
