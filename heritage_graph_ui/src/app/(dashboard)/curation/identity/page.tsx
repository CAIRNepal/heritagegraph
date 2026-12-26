'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useUserRoles } from '@/hooks/use-user-roles';
import { AccessDenied } from '@/components/access-denied';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/api-base';
import { limitOffsetSearchParams } from '@/lib/drf-pagination';
import { ListPager } from '@/components/list-pager';
import { ListEmpty, ListError, ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { toListPage, usePagedList } from '@/hooks/use-paged-list';

type CandidateRow = {
  id: string;
  status: string;
  left: { entity_type: string; entity_id: number; title: string };
  right: { entity_type: string; entity_id: number; title: string };
  created_at: string;
};

export default function IdentityQueuePage() {
  const { data: session } = useSession();
  const { isReviewer, isModerator, isLoading } = useUserRoles();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { status: 'open' },
  });
  const tab = filters.status;

  const load = useCallback(async () => {
    const qs = limitOffsetSearchParams(page, pageSize, { status: tab });
    return toListPage(
      await apiFetchJson<{ results?: CandidateRow[]; count?: number } | CandidateRow[]>(
        `${getPublicApiUrl()}/api/v1/cidoc/identity-candidates/?${qs}`,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
      ),
    );
  }, [tab, token, page, pageSize]);
  const { rows, total, loading, error, reload } = usePagedList(token && isReviewer ? load : null);

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-8 w-8 animate-spin" aria-hidden />
      </div>
    );
  }

  if (!isReviewer) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Identity resolution</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Triage suggested merges. Accepting attaches both entities to the target cluster via
          membership assertions.
        </p>
      </div>

      <Alert className="border-muted">
        <AlertTitle>For operators</AlertTitle>
        <AlertDescription className="text-sm leading-relaxed">
          <p>
            This queue is filled mainly from heuristic jobs and merge escalations. In development you can seed
            name-based duplicate pairs via{' '}
            <code className="rounded bg-muted px-1 text-xs">manage.py refresh_identity_candidates</code> or{' '}
            <code className="rounded bg-muted px-1 text-xs">make identity-candidates</code>.
            Contributor duplicate suggestions use{' '}
            <Link href="/contribute/entity-proposal" className="text-primary underline-offset-4 hover:underline">
              entity proposals
            </Link>
            .
          </p>
        </AlertDescription>
      </Alert>

      {isModerator ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Knowledge graph proposals</CardTitle>
            <CardDescription>
              Moderate contributor-submitted entity clusters and relationship assertions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" variant="outline" asChild>
              <Link href="/curation/kg-proposals">Open KG proposal queue</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Tabs id="identity-candidates" value={tab} onValueChange={(status) => setFilters({ status })}>
        <TabsList>
          <TabsTrigger value="open">Open</TabsTrigger>
          <TabsTrigger value="deferred">Deferred</TabsTrigger>
          <TabsTrigger value="accepted">Accepted</TabsTrigger>
          <TabsTrigger value="rejected">Rejected</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="mt-4 space-y-3">
          {error ? (
            <ListError
              message={getApiErrorMessage(error, 'Could not load identity candidates.')}
              onRetry={() => void reload()}
            />
          ) : rows === null ? (
            <ListSkeleton />
          ) : !rows.length ? (
            <ListEmpty title="No candidates in this tab." />
          ) : (
            rows.map((r) => (
              <Card key={r.id}>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 pb-2">
                  <div>
                    <CardTitle className="text-base font-medium">
                      {r.left.title} ↔ {r.right.title}
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {r.left.entity_type}#{r.left.entity_id} · {r.right.entity_type}#
                      {r.right.entity_id}
                    </CardDescription>
                  </div>
                  <Badge variant="secondary">{r.status}</Badge>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{r.created_at}</span>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/curation/identity/${r.id}`}>
                      Open workspace
                      <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
          <ListPager
            page={page}
            pageSize={pageSize}
            total={total}
            onPage={setPage}
            onPageSize={setPageSize}
            listId="identity-candidates"
            busy={loading}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
