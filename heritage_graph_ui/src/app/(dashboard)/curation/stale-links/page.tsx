"use client";

import { useFormat } from "@/hooks/use-format";
import { formatDate as formatDateIntl } from "@/lib/format";
import { dataApiPath } from "@/lib/api-paths";

import { useCallback, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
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
  IconAlertTriangle,
  IconCheck,
  IconExternalLink,
  IconLoader2,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { glassCard, fadeInUp } from "@/lib/design";
import { motion } from "framer-motion";
import { useUserRoles } from "@/hooks/use-user-roles";
import { AccessDenied } from "@/components/access-denied";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListSkeleton } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { toListPage, usePagedList } from "@/hooks/use-paged-list";
import { limitOffsetSearchParams } from "@/lib/drf-pagination";

interface ReconciledLinkDetail {
  id: string;
  entity_uri: string;
  match_type: string;
  target_uri: string;
  target_label: string;
  authority: string;
  is_stale: boolean;
  last_verified: string | null;
}

interface CuratorAlertRow {
  id: string;
  reconciled_link: string | null;
  reconciled_link_detail: ReconciledLinkDetail | null;
  issue_type: string;
  status: string;
  detail: string;
  detected_at: string;
  resolved_at: string | null;
  resolved_by_username: string | null;
  suggested_replacement_uri: string;
  created_at: string;
}

interface AlertsResponse {
  results?: CuratorAlertRow[];
  count?: number;
}

const ISSUE_LABELS: Record<string, string> = {
  stale_link: "Stale Link",
  label_drift: "Label Drift",
  supersession: "Assertion Superseded",
};

const ISSUE_COLORS: Record<string, string> = {
  stale_link: "bg-destructive/10 text-destructive",
  label_drift: "bg-warning-soft text-warning",
  supersession: "bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary",
};

function formatDate(iso: string | null, locale: string): string {
  if (!iso) return "—";
  return formatDateIntl(locale, iso, { year: "numeric", month: "short", day: "numeric" });
}

interface AlertCardProps {
  alert: CuratorAlertRow;
  onResolve: (id: string) => Promise<void>;
  onIgnore: (id: string) => Promise<void>;
  onUpdateTarget: (linkId: string, newUri: string) => Promise<void>;
}

function AlertCard({ alert, onResolve, onIgnore, onUpdateTarget }: AlertCardProps) {
  const { locale } = useFormat();
  const link = alert.reconciled_link_detail;
  const [busy, setBusy] = useState(false);

  const handle = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${glassCard} p-4 space-y-3`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 flex-1 min-w-0">
          {link && (
            <>
              <p className="text-sm font-semibold text-primary dark:text-primary truncate">
                Entity:{" "}
                <a
                  href={link.entity_uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary dark:text-primary hover:underline font-mono text-xs"
                >
                  {link.entity_uri}
                </a>
              </p>
              <p className="text-xs text-muted-foreground">
                <span className="font-medium">{link.match_type}Match</span>{" "}
                →{" "}
                <a
                  href={link.target_uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-primary hover:underline inline-flex items-center gap-0.5"
                >
                  {link.target_uri}
                  <IconExternalLink className="w-3 h-3" />
                </a>
                {link.target_label && (
                  <span className="ml-1 text-muted-foreground">
                    &ldquo;{link.target_label}&rdquo;
                  </span>
                )}
              </p>
            </>
          )}
          <p className="text-xs text-muted-foreground">{alert.detail}</p>
          <p className="text-xs text-muted-foreground">
            Detected: {formatDate(alert.detected_at, locale)}
          </p>
        </div>
        <Badge className={ISSUE_COLORS[alert.issue_type] ?? ""}>
          <IconAlertTriangle className="w-3 h-3 mr-1" />
          {ISSUE_LABELS[alert.issue_type] ?? alert.issue_type}
        </Badge>
      </div>

      {alert.suggested_replacement_uri && (
        <div className="text-xs text-muted-foreground bg-primary/10 dark:bg-primary/10 px-3 py-1.5 border border-primary/30 dark:border-primary/30">
          Suggested replacement:{" "}
          <a
            href={alert.suggested_replacement_uri}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-primary dark:text-primary hover:underline"
          >
            {alert.suggested_replacement_uri}
          </a>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {alert.suggested_replacement_uri && link && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              handle(() =>
                onUpdateTarget(link.id, alert.suggested_replacement_uri)
              )
            }
            className="text-xs h-7"
          >
            <IconRefresh className="w-3 h-3 mr-1" />
            Update link
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => handle(() => onResolve(alert.id))}
          className="text-xs h-7 text-success border-success/30"
        >
          <IconCheck className="w-3 h-3 mr-1" />
          Resolve
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => handle(() => onIgnore(alert.id))}
          className="text-xs h-7 text-muted-foreground"
        >
          <IconX className="w-3 h-3 mr-1" />
          Ignore
        </Button>
      </div>
    </div>
  );
}

export default function StaleLinksPage() {
  const { data: session } = useSession();
  const { isReviewer, isModerator, isLoading: rolesLoading } = useUserRoles();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { status: "open" },
  });
  const statusFilter = filters.status;

  const load = useCallback(async () => {
    const params = limitOffsetSearchParams(page, pageSize, { status: statusFilter });
    return toListPage(
      await apiFetchJson<AlertsResponse | CuratorAlertRow[]>(`${dataApiPath("curator-alerts")}/?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
  }, [token, statusFilter, page, pageSize]);
  const { rows: alerts, total: count, loading, error, reload } = usePagedList(
    token && (isReviewer || isModerator) ? load : null,
  );

  const handleResolve = async (id: string) => {
    try {
      await apiFetchJson(`${dataApiPath("curator-alerts", id, "resolve")}/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
      toast.success("Alert resolved.");
      void reload();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not resolve alert."));
    }
  };

  const handleIgnore = async (id: string) => {
    try {
      await apiFetchJson(`${dataApiPath("curator-alerts", id, "ignore")}/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
      toast.success("Alert ignored.");
      void reload();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not ignore alert."));
    }
  };

  const handleUpdateTarget = async (linkId: string, newUri: string) => {
    try {
      await apiFetchJson(`${dataApiPath("reconciled-links", linkId, "update-target")}/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ target_uri: newUri }),
      });
      toast.success("Link updated.");
      void reload();
    } catch (e) {
      toast.error(getApiErrorMessage(e, "Could not update link."));
    }
  };

  if (rolesLoading) {
    return (
      <div className="flex justify-center items-center min-h-[40vh]">
        <IconLoader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isReviewer && !isModerator) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <motion.div
      variants={fadeInUp}
      initial="hidden"
      animate="show"
      className="max-w-3xl mx-auto py-6 space-y-4 px-4"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Stale Reconciliation Links
          </h1>
          <p className="text-sm text-muted-foreground">
            Authority links flagged by the weekly re-reconciliation check.
          </p>
        </div>
        {count > 0 && (
          <Badge variant="outline">
            {count} alert{count !== 1 ? "s" : ""}
          </Badge>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Select
          value={statusFilter}
          onValueChange={(status) => setFilters({ status })}
        >
          <SelectTrigger className="w-36 h-8 text-xs">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
            <SelectItem value="ignored">Ignored</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void reload()}
          className="h-8 text-xs"
        >
          <IconRefresh className="w-3.5 h-3.5 mr-1" />
          Refresh
        </Button>
      </div>

      {error ? (
        <ListError
          message={getApiErrorMessage(error, "Could not load curator alerts.")}
          onRetry={() => void reload()}
        />
      ) : alerts === null ? (
        <ListSkeleton />
      ) : alerts.length === 0 ? (
        <ListEmpty
          title={
            statusFilter === "open"
              ? "No open alerts — all authority links are healthy."
              : `No ${statusFilter} alerts found.`
          }
        />
      ) : (
        <div id="curator-alerts" className="space-y-3">
          {alerts.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              onResolve={handleResolve}
              onIgnore={handleIgnore}
              onUpdateTarget={handleUpdateTarget}
            />
          ))}
        </div>
      )}
      <ListPager
        page={page}
        pageSize={pageSize}
        total={count}
        onPage={setPage}
        onPageSize={setPageSize}
        listId="curator-alerts"
        busy={loading}
      />
    </motion.div>
  );
}
