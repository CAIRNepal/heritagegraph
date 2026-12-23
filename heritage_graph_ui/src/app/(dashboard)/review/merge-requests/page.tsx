"use client";

import { useFormat } from "@/hooks/use-format";
import { dataApiPath } from "@/lib/api-paths";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { fadeInUp } from "@/lib/design";
import { ListPager } from "@/components/list-pager";
import { limitOffsetSearchParams, totalPages } from "@/lib/drf-pagination";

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

const PAGE_SIZE = 10;

export default function MergeRequestsPage() {
  const { date } = useFormat();
  const { data: session } = useSession();
  const [items, setItems] = useState<MergeRequestSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!session?.accessToken) return;
    setLoading(true);
    fetch(`${dataApiPath("merge-requests")}/?${limitOffsetSearchParams(page, PAGE_SIZE)}`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    })
      .then((r) => r.json())
      .then((d) => {
        const list = Array.isArray(d) ? d : d.results ?? [];
        setItems(list);
        setTotal(Array.isArray(d) ? list.length : d.count ?? list.length);
      })
      .finally(() => setLoading(false));
  }, [session, page]);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <motion.div variants={fadeInUp} initial="hidden" animate="show">
        <h1 className="text-2xl font-bold">Merge Requests</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Review and approve project contributions into the main graph.
        </p>
      </motion.div>

      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      )}

      {!loading && items.length === 0 && (
        <p className="text-sm text-muted-foreground">No merge requests found.</p>
      )}

      {!loading && items.map((mr, i) => (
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
        pages={totalPages(total, PAGE_SIZE)}
        onPage={setPage}
        total={total}
        pageSize={PAGE_SIZE}
        busy={loading}
      />
    </div>
  );
}
