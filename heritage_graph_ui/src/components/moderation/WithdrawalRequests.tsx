"use client";

import { useCallback, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useListState } from "@/hooks/use-list-state";
import { usePagedList } from "@/hooks/use-paged-list";
import { decideWithdrawal, fetchWithdrawalsPage } from "@/lib/dataset-submission/api";
import type { WithdrawalRequest } from "@/lib/dataset-submission/types";

/** Requests to take published datasets down. Renders nothing when none are waiting. */
export function WithdrawalRequests() {
  const t = useTranslations("datasetModeration");
  const tLists = useTranslations("datasetLists");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const { page, pageSize, pageSizes, setPage, setPageSize } = useListState({ prefix: "withdrawal", pageSize: 10 });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [decisionFailed, setDecisionFailed] = useState(false);
  const [takingDown, setTakingDown] = useState<WithdrawalRequest | null>(null);

  const load = useCallback(
    () => fetchWithdrawalsPage(token ?? "", { page, pageSize }),
    [token, page, pageSize],
  );
  const { rows, total, loading, error, reload } = usePagedList<WithdrawalRequest>(token ? load : null);
  const failed = decisionFailed || Boolean(error);

  async function decide(id: string, decision: "approve" | "refuse") {
    if (!token || busy) return;
    setBusy(id);
    setDecisionFailed(false);
    try {
      await decideWithdrawal(token, id, decision, (notes[id] ?? "").trim());
      await reload();
    } catch {
      setDecisionFailed(true);
    }
    setBusy(null);
  }

  if (total === 0 && !failed) return null;

  return (
    <section aria-labelledby="ds-withdrawals" className="mx-auto flex max-w-5xl flex-col gap-3 p-4 md:p-6">
      <h2 id="ds-withdrawals" className="text-lg font-semibold">
        {t("withdrawalsHeading")}
      </h2>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t("withdrawalError")}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y border">
        {(rows ?? []).map((r) => (
          <li key={r.id} className="flex flex-col gap-2 p-3 text-sm">
            <span className="font-medium">{r.submission_title}</span>
            <span className="whitespace-pre-wrap">{r.reason}</span>
            <Textarea
              aria-label={t("withdrawalNote", { title: r.submission_title })}
              placeholder={t("withdrawalNote", { title: r.submission_title })}
              value={notes[r.id] ?? ""}
              onChange={(e) => setNotes((all) => ({ ...all, [r.id]: e.target.value }))}
            />
            <div className="flex gap-3">
              <Button type="button" variant="destructive" disabled={busy !== null} onClick={() => setTakingDown(r)}>
                {busy === r.id ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                {t("withdrawalApprove")}
              </Button>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => decide(r.id, "refuse")}>
                {t("withdrawalRefuse")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ListPager
        page={page}
        pageSize={pageSize}
        pageSizes={pageSizes}
        total={total}
        onPage={setPage}
        onPageSize={setPageSize}
        listId="ds-withdrawals"
        busy={loading}
      />
      <ConfirmActionDialog
        open={takingDown !== null}
        onOpenChange={(open) => !open && setTakingDown(null)}
        title={tLists("takeDownTitle", { title: takingDown?.submission_title ?? "" })}
        description={tLists("takeDownBody")}
        confirmLabel={t("withdrawalApprove")}
        confirmVariant="destructive"
        onConfirm={async () => {
          if (takingDown) await decide(takingDown.id, "approve");
          setTakingDown(null);
        }}
      />
    </section>
  );
}
