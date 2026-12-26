"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { countryName } from "@/lib/dataset-submission/country";

import { ClientPagedList } from "@/components/client-paged-list";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/components/contribute/dataset/MySubmissionsList";
import { SubmissionStatusLabel, ValidationReport } from "@/components/contribute/dataset/ValidationReport";
import {
  approveSubmission,
  downloadAttachment,
  downloadOriginal,
  fetchSubmission,
  rejectSubmission,
  requestChanges,
  retryImport,
} from "@/lib/dataset-submission/api";
import { LICENCES, STATUS_LABELS } from "@/lib/dataset-submission/constants";
import {
  existingSubjectIri,
  importFailureNote,
  needsExistingAcknowledgement,
} from "@/lib/dataset-submission/report";
import type {
  DatasetSubmissionDetail,
  ModerationActionResult,
  ReviewComment,
  SubmissionAttachment,
} from "@/lib/dataset-submission/types";

import { CatalogPreviewTable } from "./CatalogPreviewTable";
import { ReviewCommentEditor } from "./ReviewCommentEditor";

interface ModerationDetailProps {
  id: string;
}

type Busy = "approve" | "changes" | "reject" | "retry" | null;

/** Moderator view of one submission. All contributed text is rendered as escaped React text. */
export function ModerationDetail({ id }: ModerationDetailProps) {
  const t = useTranslations("datasetModeration");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [sub, setSub] = useState<DatasetSubmissionDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [comments, setComments] = useState<ReviewComment[]>([]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchSubmission(token, id)
      .then((s) => {
        if (!cancelled) setSub(s);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, id]);

  function errorMessage(result: Extract<ModerationActionResult, { kind: "error" | "network_error" }>): string {
    if (result.kind === "network_error") return t("networkError");
    if (result.status === 403) {
      return result.code === "self_approval" || /own submission/i.test(result.message)
        ? t("selfApproval")
        : t("forbidden");
    }
    if (result.status === 409) return result.code === "sensitive_blocked" ? t("sensitiveBlocked") : t("conflict");
    return t("actionError");
  }

  async function run(kind: Exclude<Busy, null>, call: (token: string) => Promise<ModerationActionResult>) {
    if (!token || busy) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    const result = await call(token);
    setBusy(null);
    if (result.kind !== "ok") {
      setError(errorMessage(result));
      return;
    }
    const next = result.submission;
    setSub(next);
    setRejecting(false);
    setReason("");
    // A failed import is HTTP 200 with status IMPORT_FAILED: never report it as success.
    if (next.status === "IMPORTED") setNotice(t("approvedDone"));
    else if (next.status === "APPROVED") setNotice(t("approvedQueued"));
    else if (next.status === "REJECTED") setNotice(t("rejectedDone"));
    else if (next.status === "CHANGES_REQUESTED") setNotice(t("changesDone"));
  }

  function onApprove() {
    return run("approve", (tk) => approveSubmission(tk, id, acknowledged));
  }

  function onRetry() {
    return run("retry", (tk) => retryImport(tk, id));
  }

  function onConfirmReject() {
    if (!reason.trim()) {
      setReasonError(true);
      return;
    }
    setReasonError(false);
    return run("reject", (tk) => rejectSubmission(tk, id, reason.trim()));
  }

  function onRequestChanges() {
    if (!reason.trim()) {
      setReasonError(true);
      return;
    }
    setReasonError(false);
    const filled = comments.filter((c) => c.comment.trim());
    return run("changes", (tk) => requestChanges(tk, id, reason.trim(), filled));
  }

  async function onDownloadAttachment(file: SubmissionAttachment) {
    if (!token || !sub) return;
    setDownloadError(false);
    try {
      await downloadAttachment(token, sub.id, file);
    } catch {
      setDownloadError(true);
    }
  }

  async function onDownload() {
    if (!token || !sub) return;
    setDownloadError(false);
    try {
      await downloadOriginal(token, sub.id, `submission-${sub.id}.ttl`);
    } catch {
      setDownloadError(true);
    }
  }

  if (failed) {
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <Alert variant="destructive">
          <AlertDescription>{t("loadOneError")}</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!sub) {
    return <p className="mx-auto max-w-3xl p-4 text-sm text-muted-foreground md:p-6">{t("loadingOne")}</p>;
  }

  const report = sub.validation_report;
  const existing = report?.existing_subjects ?? [];
  const needsAck = report ? needsExistingAcknowledgement(report) : false;
  const sensitive = Boolean(sub.contains_sensitive);
  const licenceLabel = LICENCES.find((l) => l.iri === sub.licence)?.label ?? sub.licence;
  const canApprove = sub.status === "PENDING_REVIEW";
  // APPROVED: a large file waiting for or in the background import, or an import
  // that never finished (the process died after approval). Retry is safe for both.
  const importing = sub.status === "APPROVED";
  const canRetry = sub.status === "IMPORT_FAILED" || importing;
  const approveDisabled = busy !== null || sensitive || (needsAck && !acknowledged);
  const contributor = typeof sub.contributor === "string" ? sub.contributor : "";
  const failureNote = canRetry ? importFailureNote(sub.events) : "";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-2">
        <Link href="/moderation" className="text-sm underline">
          {t("back")}
        </Link>
        <h1 className="text-2xl font-semibold">{sub.title}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SubmissionStatusLabel status={sub.status} />
          <span className="text-sm text-muted-foreground">
            {t("submittedBy", { name: contributor, date: formatDate(sub.created_at) })}
          </span>
        </div>
      </header>

      {sensitive ? (
        <Alert variant="destructive">
          <AlertDescription>
            <span className="block font-semibold">{t("sensitiveBannerTitle")}</span>
            <span>{t("sensitiveBannerBody")}</span>
          </AlertDescription>
        </Alert>
      ) : null}

      {canRetry ? (
        <section
          aria-labelledby="ds-import-failed"
          className={`flex flex-col gap-1 border p-3 ${importing ? "border-border" : "border-destructive"}`}
        >
          <h2 id="ds-import-failed" className="text-lg font-semibold">
            {importing ? t("importIncompleteHeading") : t("importFailedHeading")}
          </h2>
          {importing ? (
            <p className="text-sm">{t("importIncompleteBody")}</p>
          ) : (
            <>
              <p className="text-sm">{t("importFailedBody")}</p>
              <pre className="whitespace-pre-wrap break-words text-sm">{failureNote || t("importFailedNoNote")}</pre>
            </>
          )}
        </section>
      ) : null}

      {sub.status === "REJECTED" && sub.rejection_reason ? (
        <Alert>
          <AlertDescription>
            <span className="font-semibold">{t("rejectionReason")}:</span>{" "}
            <span className="whitespace-pre-wrap">{sub.rejection_reason}</span>
          </AlertDescription>
        </Alert>
      ) : null}

      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {sub.attachments?.length ? (
        <section aria-labelledby="ds-attachments" className="flex flex-col gap-2 border border-border p-3">
          <h2 id="ds-attachments" className="text-lg font-semibold">
            {t("attachmentsHeading")}
          </h2>
          <ul className="flex flex-wrap gap-3">
            {sub.attachments.map((file) => (
              <li key={file.name}>
                <Button type="button" variant="outline" onClick={() => onDownloadAttachment(file)}>
                  {t(`attachment.${file.name}`)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="ds-meta" className="flex flex-col gap-1">
        <h2 id="ds-meta" className="text-lg font-semibold">
          {t("detailsHeading")}
        </h2>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("institution")}</dt>
          <dd>{sub.institution}</dd>
          <dt className="text-muted-foreground">{t("licence")}</dt>
          <dd>{licenceLabel}</dd>
          <dt className="text-muted-foreground">{t("country")}</dt>
          <dd>{sub.country ? countryName(sub.country) : t("countryMissing")}</dd>
          {sub.description ? (
            <>
              <dt className="text-muted-foreground">{t("description")}</dt>
              <dd className="whitespace-pre-wrap">{sub.description}</dd>
            </>
          ) : null}
          {sub.rights_statement ? (
            <>
              <dt className="text-muted-foreground">{t("rights")}</dt>
              <dd className="whitespace-pre-wrap">{sub.rights_statement}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">{t("sensitiveField")}</dt>
          <dd>{sensitive ? t("yes") : t("no")}</dd>
        </dl>
        <div className="mt-2">
          <Button type="button" variant="outline" onClick={onDownload}>
            {t("downloadTtl")}
          </Button>
        </div>
        {downloadError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("downloadError")}
          </p>
        ) : null}
      </section>

      {report ? (
        <ValidationReport report={{ ...report, existing_subjects: [] }} status={sub.status} />
      ) : null}

      {report ? <CatalogPreviewTable entries={report.catalog_preview ?? []} /> : null}

      {needsAck ? (
        <section aria-labelledby="ds-existing" className="flex flex-col gap-2 border border-border p-3">
          <h2 id="ds-existing" className="text-lg font-semibold">
            {t("existingHeading")}
          </h2>
          {existing.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{t("existingBody")}</p>
              <ClientPagedList items={existing} prefix="existing">
                {(visible) => (
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                    {visible.map((entry, i) => {
                      const source =
                        typeof entry === "object" && entry.source === "graph"
                          ? t("existingSourceGraph")
                          : typeof entry === "object" && entry.source === "catalog"
                            ? t("existingSourceCatalog")
                            : "";
                      return (
                        <li key={`${existingSubjectIri(entry)}-${i}`}>
                          <span className="break-all font-mono">{existingSubjectIri(entry)}</span>
                          {source ? <span className="text-muted-foreground"> ({source})</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </ClientPagedList>
            </>
          ) : null}
          {report?.existing_check?.ok === false ? <p className="text-sm">{t("existingCheckFailed")}</p> : null}
          {canApprove ? (
            <div className="flex items-center gap-2">
              <Checkbox
                id="ds-ack"
                checked={acknowledged}
                onCheckedChange={(v) => setAcknowledged(v === true)}
              />
              <Label htmlFor="ds-ack">{t("acknowledge")}</Label>
            </div>
          ) : null}
        </section>
      ) : null}

      {canApprove || canRetry ? (
        <section aria-labelledby="ds-actions" className="flex flex-col gap-3">
          <h2 id="ds-actions" className="text-lg font-semibold">
            {t("actionsHeading")}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {canApprove ? (
              <Button type="button" onClick={onApprove} disabled={approveDisabled}>
                {busy === "approve" ? (
                  <>
                    <Spinner data-icon="inline-start" aria-hidden />
                    {t("approving")}
                  </>
                ) : (
                  t("approve")
                )}
              </Button>
            ) : null}
            {canRetry ? (
              <Button type="button" onClick={onRetry} disabled={busy !== null || sensitive}>
                {busy === "retry" ? (
                  <>
                    <Spinner data-icon="inline-start" aria-hidden />
                    {t("retrying")}
                  </>
                ) : (
                  t("retry")
                )}
              </Button>
            ) : null}
            {canApprove ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null}
                onClick={() => setRejecting(true)}
              >
                {t("reject")}
              </Button>
            ) : null}
          </div>

          {rejecting && canApprove ? (
            <div className="flex flex-col gap-2 border p-3">
              <Label htmlFor="ds-reason">{t("rejectReasonLabel")}</Label>
              <Textarea
                id="ds-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-invalid={reasonError}
              />
              {reasonError ? <p className="text-sm text-destructive">{t("rejectReasonRequired")}</p> : null}
              <ReviewCommentEditor comments={comments} onChange={setComments} />
              <div className="flex gap-3">
                <Button type="button" disabled={busy !== null} onClick={onRequestChanges}>
                  {busy === "changes" ? (
                    <>
                      <Spinner data-icon="inline-start" aria-hidden />
                      {t("sendingBack")}
                    </>
                  ) : (
                    t("requestChanges")
                  )}
                </Button>
                <Button type="button" variant="destructive" disabled={busy !== null} onClick={onConfirmReject}>
                  {busy === "reject" ? (
                    <>
                      <Spinner data-icon="inline-start" aria-hidden />
                      {t("rejecting")}
                    </>
                  ) : (
                    t("rejectConfirm")
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => {
                    setRejecting(false);
                    setReasonError(false);
                  }}
                >
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="ds-history" className="flex flex-col gap-2">
        <h2 id="ds-history" className="text-lg font-semibold">
          {t("historyHeading")}
        </h2>
        <ol className="flex flex-col divide-y border">
          {sub.events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 p-3 text-sm">
              <span>
                {t("historyEntry", {
                  status: STATUS_LABELS[e.to_status] ?? e.to_status,
                  actor: e.actor ?? t("system"),
                  date: formatDate(e.created_at),
                })}
              </span>
              {e.note ? <span className="whitespace-pre-wrap text-muted-foreground">{e.note}</span> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
