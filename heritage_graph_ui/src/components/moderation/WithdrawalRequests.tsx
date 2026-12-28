"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decideWithdrawal, fetchWithdrawals } from "@/lib/dataset-submission/api";
import type { WithdrawalRequest } from "@/lib/dataset-submission/types";

/** Requests to take published datasets down. Renders nothing when none are waiting. */
export function WithdrawalRequests() {
  const t = useTranslations("datasetModeration");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [rows, setRows] = useState<WithdrawalRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchWithdrawals(token)
      .then((found) => {
        if (!cancelled) setRows(found.filter((r) => r.status === "pending"));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function decide(id: string, decision: "approve" | "refuse") {
    if (!token || busy) return;
    setBusy(id);
    setFailed(false);
    try {
      await decideWithdrawal(token, id, decision, (notes[id] ?? "").trim());
      setRows((all) => all.filter((r) => r.id !== id));
    } catch {
      setFailed(true);
    }
    setBusy(null);
  }

  if (rows.length === 0 && !failed) return null;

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
        {rows.map((r) => (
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
              <Button type="button" variant="destructive" disabled={busy !== null} onClick={() => decide(r.id, "approve")}>
                {t("withdrawalApprove")}
              </Button>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => decide(r.id, "refuse")}>
                {t("withdrawalRefuse")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
