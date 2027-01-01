"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetchJson } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import { cn } from "@/lib/utils";

import { fetchRecordAccess, tap, useToken } from "./common";
import { recordAction, type RecordAccess } from "./logic";

const PROBLEMS = ["contradiction", "questionable_source", "sensitive_content", "suspected_duplicate", "other"] as const;

interface ReportProblemProps {
  name: string;
  /** The record's review entry, when the page already has it. */
  entityId?: string;
  /** A public record reference (`hg-structure-12` or a QID), when it does not. */
  recordRef?: string;
}

type Status = "closed" | "checking" | "ready" | "sending" | "sent" | "unavailable" | "error";

/** "This is wrong": raises a review flag on a record for reviewers to look at. */
export function ReportProblem({ name, entityId, recordRef }: ReportProblemProps) {
  const t = useTranslations("contributeAids.report");
  const id = useId();
  const token = useToken();
  const [status, setStatus] = useState<Status>("closed");
  const [target, setTarget] = useState<string | null>(null);
  const [access, setAccess] = useState<RecordAccess | null>(null);
  const [type, setType] = useState<(typeof PROBLEMS)[number]>("contradiction");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const open = async (next: boolean) => {
    if (!next) return setStatus("closed");
    setError("");
    setReason("");
    if (entityId) {
      setTarget(entityId);
      return setStatus("ready");
    }
    if (!token || !recordRef) return setStatus("unavailable");
    setStatus("checking");
    try {
      const row = (await fetchRecordAccess(token, [recordRef]))[recordRef] ?? null;
      setAccess(row);
      setTarget(row?.entity_id ?? null);
      setStatus(row?.entity_id ? "ready" : "unavailable");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  };

  const send = async () => {
    if (!token || !target) return;
    setStatus("sending");
    setError("");
    try {
      await apiFetchJson(`${dataApiPath("review-flags")}/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ entity: target, flag_type: type, reason: reason.trim() }),
      });
      setStatus("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("ready");
    }
  };

  return (
    <Dialog open={status !== "closed"} onOpenChange={(next) => void open(next)}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className={cn(tap, "gap-2")}>
          <HgIcon name="help" className="size-4" />
          {t("open")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        {status === "checking" ? <p role="status" className="text-sm">{t("checking")}</p> : null}
        {status === "error" ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {status === "sent" ? (
          <p role="status" className="border border-success/40 bg-success/10 p-3 text-sm">{t("sent")}</p>
        ) : null}
        {status === "unavailable" ? (
          <div className="space-y-3 text-sm">
            <p className="leading-relaxed">{t("unavailable")}</p>
            {access?.can_edit ? (
              <Button asChild className={tap}>
                <Link href={recordAction(access).href.replace("intent=edit", "intent=report")}>{t("correct")}</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
        {status === "ready" || status === "sending" ? (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">{t("what")}</legend>
              {PROBLEMS.map((p) => (
                <label key={p} className={cn(tap, "flex cursor-pointer items-center gap-3 border px-3 text-sm",
                  type === p ? "border-primary bg-primary/5" : "border-border")}>
                  <input type="radio" name={`${id}type`} className="size-4 accent-primary" checked={type === p}
                    onChange={() => setType(p)} />
                  {t(`types.${p}`)}
                </label>
              ))}
            </fieldset>
            <div className="space-y-1">
              <Label htmlFor={`${id}r`}>{t("reason")}</Label>
              <Textarea id={`${id}r`} rows={3} required value={reason} className="text-base sm:text-sm"
                onChange={(e) => setReason(e.target.value)} />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className={cn(tap, "w-full")} disabled={status === "sending" || !reason.trim()}>
              {status === "sending" ? t("sending") : t("send")}
            </Button>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
