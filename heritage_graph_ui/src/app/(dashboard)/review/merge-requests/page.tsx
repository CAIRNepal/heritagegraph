"use client";

import { useFormat } from "@/hooks/use-format";
import { dataApiPath } from "@/lib/api-paths";

import { useCallback } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { fadeInUp } from "@/lib/design";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListSkeleton } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { toListPage, usePagedList } from "@/hooks/use-paged-list";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { limitOffsetSearchParams } from "@/lib/drf-pagination";

interface MergeRequestSummary {
  id: string;
  status: string;
  project_title: string;
  project_slug: string;
  opened_by_username: string;
  opened_at: string;
  conflict_diff: { added_count?: number; conflict_count?: number };
}

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-warning-soft text-warning",
  changes_requested: "bg-warning-soft text-warning",
  approved: "bg-primary/10 text-primary",
  merged: "bg-success/10 text-success",
  rejected: "bg-destructive/10 text-destructive",
};

export default function MergeRequestsPage() {
  const { date } = useFormat();
  const { data: session } = useSession();
  const token = session?.accessToken;
  const { page, pageSize, setPage, setPageSize } = useListState({ pageSize: 10 });
  const load = useCallback(
    async () =>
      toListPage(
        await apiFetchJson<MergeRequestSummary[] | { count?: number; results?: MergeRequestSummary[] }>(
          `${dataApiPath("merge-requests")}/?${limitOffsetSearchParams(page, pageSize)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        ),
      ),
    [token, page, pageSize],
  );
  const { rows, total, loading, error, reload } = usePagedList(token ? load : null);

  return (
    <div id="merge-requests" className="mx-auto max-w-3xl space-y-6 p-6">
      <motion.div variants={fadeInUp} initial="hidden" animate="show">
        <h1 className="text-2xl font-bold">Merge Requests</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Review and approve project contributions into the main graph.
        </p>
      </motion.div>

      {error ? (
        <ListError
          message={getApiErrorMessage(error, "Could not load merge requests.")}
          onRetry={() => void reload()}
        />
      ) : rows === null ? (
        <ListSkeleton />
      ) : rows.length === 0 ? (
        <ListEmpty title="No merge requests found." />
      ) : null}

      {!error && rows?.map((mr, i) => (
        <motion.div
          key={mr.id}
          variants={fadeInUp}
          initial="hidden"
          animate="show"
          transition={{ delay: i * 0.04 }}
          className="border bg-card p-4 hover:border-primary/50 transition-colors"
        >
          <Link href={`/review/${mr.id}`} className="block space-y-1.5">
            <div className="flex items-center gap-2 justify-between">
              <p className="text-sm font-semibold">{mr.project_title}</p>
              <Badge className={STATUS_COLORS[mr.status] ?? "bg-muted text-muted-foreground"}>
                {mr.status.replace("_", " ")}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Opened by {mr.opened_by_username} ·{" "}
              {date(mr.opened_at)}
              {mr.conflict_diff?.added_count !== undefined && (
                <> · {mr.conflict_diff.added_count} triples</>
              )}
              {!!mr.conflict_diff?.conflict_count && (
                <> · {mr.conflict_diff.conflict_count} conflicts</>
              )}
            </p>
          </Link>
        </motion.div>
      ))}

      <ListPager
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={setPageSize}
        listId="merge-requests"
        busy={loading}
      />
    </div>
  );
}
