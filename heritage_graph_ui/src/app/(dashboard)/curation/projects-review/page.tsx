"use client";

import { useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AccessDenied } from "@/components/access-denied";
import { fadeInUp, glassCard } from "@/lib/design";
import { getApiErrorMessage } from "@/lib/api-client";
import { useUserRoles } from "@/hooks/use-user-roles";
import {
  listProjectsPage,
  PROJECT_STATE_LABELS,
} from "@/lib/projects-api";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListSkeleton } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { toListPage, usePagedList } from "@/hooks/use-paged-list";

export default function ProjectsReviewQueuePage() {
  const { data: session, status } = useSession();
  const { isReviewer, isModerator, isLoading: rolesLoading } = useUserRoles();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const { page, pageSize, setPage, setPageSize } = useListState();
  const load = useCallback(
    async () =>
      toListPage(await listProjectsPage(token, { state: "in_review", ordering: "submitted_at", page, pageSize })),
    [token, page, pageSize],
  );
  const ready = !rolesLoading && !!token && (isReviewer || isModerator);
  const { rows, total, loading, error, reload } = usePagedList(ready ? load : null);

  if (!rolesLoading && status === "authenticated" && !(isReviewer || isModerator)) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <div id="project-review-queue" className="space-y-6 max-w-4xl mx-auto">
      <motion.div initial="hidden" animate="show" variants={fadeInUp} className="space-y-1">
        <h1 className="text-2xl font-bold">Project dossiers — in review</h1>
        <p className="text-sm text-muted-foreground">
          Submitted contributor projects awaiting approval. Open the workspace to approve, request a
          revision, or withdraw.
        </p>
      </motion.div>

      {error ? (
        <ListError message={getApiErrorMessage(error)} onRetry={() => void reload()} />
      ) : rows === null ? (
        <ListSkeleton />
      ) : rows.length === 0 ? (
        <ListEmpty title="No projects are awaiting review right now." />
      ) : (
        rows.map((p) => (
          <motion.div
            key={p.id}
            initial="hidden"
            animate="show"
            variants={fadeInUp}
            className={`${glassCard} p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-semibold text-base truncate">{p.title}</h2>
                <Badge variant="secondary" className="text-[10px]">
                  {PROJECT_STATE_LABELS[p.state] ?? p.state}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {p.owner.username} · {p.slug} · {p.entity_count} entities · {p.asset_count} assets
              </p>
            </div>
            <Button variant="outline" size="sm" asChild className="shrink-0">
              <Link href={`/contribute/projects/${encodeURIComponent(p.slug)}`}>Open</Link>
            </Button>
          </motion.div>
        ))
      )}
      <ListPager
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={setPageSize}
        listId="project-review-queue"
        busy={loading}
      />
    </div>
  );
}
