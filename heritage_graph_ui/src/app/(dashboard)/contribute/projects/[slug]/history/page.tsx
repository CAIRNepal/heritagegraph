"use client";

import { dataApiPath } from "@/lib/api-paths";

import { useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListSkeleton } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { toListPage, usePagedList } from "@/hooks/use-paged-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  IconArrowLeft,
  IconReplace,
  IconCheck,
  IconCircleDashed,
} from "@tabler/icons-react";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { glassCard, fadeInUp } from "@/lib/design";
import { motion } from "framer-motion";

interface SupersedesInfo {
  id: string;
  asserted_property: string;
  asserted_value: string;
  reconciliation_status: string;
}

interface AssertionRow {
  id: string;
  asserted_property: string;
  asserted_value: string;
  confidence: string;
  reconciliation_status: string;
  created_at: string;
  updated_at: string;
  supersedes: SupersedesInfo | null;
  content_type: string | null;
  object_id: string | null;
}

interface HistoryResponse {
  count: number;
  page: number;
  page_size: number;
  results: AssertionRow[];
}

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-muted text-muted-foreground",
  accepted: "bg-success/10 text-success",
  disputed: "bg-warning-soft text-warning",
  superseded: "bg-destructive/10 text-destructive",
};

const CONFIDENCE_LABELS: Record<string, string> = {
  confirmed: "confirmed",
  likely: "likely",
  possible: "possible",
  unlikely: "unlikely",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AssertionCard({ row }: { row: AssertionRow }) {
  return (
    <div className={`${glassCard} p-4 space-y-2`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 flex-1 min-w-0">
          <p className="text-sm font-medium text-primary dark:text-primary truncate">
            <span className="font-mono text-xs text-primary dark:text-primary mr-1">
              {row.asserted_property}
            </span>
            ={" "}
            <span className="font-semibold">{row.asserted_value || "—"}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {row.content_type && row.object_id && (
              <span className="mr-2">
                Entity:{" "}
                <span className="font-mono">
                  {row.content_type}#{row.object_id}
                </span>
              </span>
            )}
            {row.confidence && (
              <span>
                confidence:{" "}
                <span className="font-medium">
                  {CONFIDENCE_LABELS[row.confidence] ?? row.confidence}
                </span>
              </span>
            )}
          </p>
        </div>
        <Badge className={STATUS_COLORS[row.reconciliation_status] ?? ""}>
          {row.reconciliation_status === "accepted" && (
            <IconCheck className="w-3 h-3 mr-1" />
          )}
          {row.reconciliation_status === "superseded" && (
            <IconReplace className="w-3 h-3 mr-1" />
          )}
          {row.reconciliation_status === "pending" && (
            <IconCircleDashed className="w-3 h-3 mr-1" />
          )}
          {row.reconciliation_status}
        </Badge>
      </div>

      {row.supersedes && (
        <div className="flex items-center gap-2 text-xs bg-warning-soft border border-warning/30 px-3 py-1.5">
          <IconReplace className="w-3.5 h-3.5 text-warning flex-shrink-0" />
          <span className="text-warning">
            SUPERSEDES{" "}
            <span className="font-mono">{row.supersedes.asserted_property}</span>
            {" = "}
            <span className="line-through text-warning">
              {row.supersedes.asserted_value}
            </span>
          </span>
        </div>
      )}

      <p className="text-xs text-muted-foreground">{formatDate(row.created_at)}</p>
    </div>
  );
}

export default function ProjectHistoryPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const { page, pageSize, filters, setPage, setFilters } = useListState({ pageSizes: [20], filters: { type: "all" } });
  const entityTypeFilter = filters.type;

  const load = useCallback(async () => {
    const params = new URLSearchParams({ project_slug: slug, page: String(page) });
    if (entityTypeFilter !== "all") params.set("entity_type", entityTypeFilter);
    return toListPage(
      await apiFetchJson<HistoryResponse>(`${dataApiPath("project-assertion-history")}/?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
  }, [token, slug, page, entityTypeFilter]);
  const { rows, total: count, loading, error, reload } = usePagedList(token && slug ? load : null);

  return (
    <motion.div
      variants={fadeInUp}
      initial="hidden"
      animate="show"
      className="max-w-3xl mx-auto py-6 space-y-4 px-4"
    >
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/contribute/projects/${slug}`}>
            <IconArrowLeft className="w-4 h-4 mr-1" />
            Back
          </Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">
          Assertion History
        </h1>
        {count > 0 && (
          <Badge variant="outline" className="ml-auto">
            {count} assertion{count !== 1 ? "s" : ""}
          </Badge>
        )}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3">
        <Select
          value={entityTypeFilter}
          onValueChange={(type) => setFilters({ type })}
        >
          <SelectTrigger className="w-44 h-8 text-xs">
            <SelectValue placeholder="All entity types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All entity types</SelectItem>
            <SelectItem value="architecturalstructure">
              Architectural Structure
            </SelectItem>
            <SelectItem value="deity">Deity</SelectItem>
            <SelectItem value="festival">Festival</SelectItem>
            <SelectItem value="person">Person</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* List */}
      {error ? (
        <ListError
          message={getApiErrorMessage(error, "Could not load assertion history.")}
          onRetry={() => void reload()}
        />
      ) : rows === null ? (
        <ListSkeleton />
      ) : rows.length === 0 ? (
        <ListEmpty title="No assertions recorded yet for this project." />
      ) : (
        <div id="assertion-history" className="space-y-3">
          {rows.map((row) => (
            <AssertionCard key={row.id} row={row} />
          ))}
        </div>
      )}

      <ListPager
        page={page}
        pageSize={pageSize}
        total={count}
        onPage={setPage}
        listId="assertion-history"
        busy={loading}
      />
    </motion.div>
  );
}
