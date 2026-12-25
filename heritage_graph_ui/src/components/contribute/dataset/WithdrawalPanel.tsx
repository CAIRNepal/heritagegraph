"use client";

import { useEffect, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fetchWithdrawals, requestWithdrawal } from "@/lib/dataset-submission/api";
import type { WithdrawalRequest } from "@/lib/dataset-submission/types";

interface WithdrawalPanelProps {
  id: string;
  token: string;
}

/** Ask for a published dataset to be taken down. A moderator decides. */
export function WithdrawalPanel({ id, token }: WithdrawalPanelProps) {
  const [latest, setLatest] = useState<WithdrawalRequest | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchWithdrawals(token)
      .then((rows) => {
        const mine = rows.filter((r) => r.submission === id);
        if (!cancelled) setLatest(mine[mine.length - 1] ?? null);
      })
      .catch(() => {
        /* the form still works; the API refuses a second pending request */
      });
    return () => {
      cancelled = true;
    };
  }, [token, id]);

  async function onSend() {
    if (!reason.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setLatest(await requestWithdrawal(token, id, reason.trim()));
      setOpen(false);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="ds-withdraw" className="flex flex-col gap-2">
      <h2 id="ds-withdraw" className="text-lg font-semibold">
        Withdrawal
      </h2>
      {latest?.status === "pending" ? (
        <Alert>
          <AlertDescription>
            Your withdrawal request is waiting for a moderator. The records stay public until it is decided.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {latest?.status === "refused" ? (
            <p className="text-sm">
              Your last request was refused{latest.decision_note ? `: ${latest.decision_note}` : "."}
            </p>
          ) : null}
          {open ? (
            <div className="flex flex-col gap-2 border p-3">
              <Label htmlFor="ds-withdraw-reason">Why should this dataset be taken down?</Label>
              <Textarea id="ds-withdraw-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-3">
                <Button type="button" onClick={onSend} disabled={busy || !reason.trim()}>
                  {busy ? "Sending…" : "Send request"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <Button type="button" variant="outline" onClick={() => setOpen(true)}>
                Ask to withdraw
              </Button>
            </div>
          )}
          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              Could not send the request. Only the person who uploaded the dataset can ask.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
