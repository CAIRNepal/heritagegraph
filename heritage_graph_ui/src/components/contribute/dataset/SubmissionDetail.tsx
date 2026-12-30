"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { downloadOriginal, fetchSubmission } from "@/lib/dataset-submission/api";
import { LICENCES, STATUS_LABELS } from "@/lib/dataset-submission/constants";
import { countryName } from "@/lib/dataset-submission/country";
import type { DatasetSubmissionDetail } from "@/lib/dataset-submission/types";

import { DatasetUploadForm, VALIDATION_POLL_MS } from "./DatasetUploadForm";
import { formatDate } from "./MySubmissionsList";
import { SubmissionStatusLabel, ValidationReport } from "./ValidationReport";
import { WithdrawalPanel } from "./WithdrawalPanel";

interface SubmissionDetailProps {
  id: string;
}

const CORRECTABLE = ["VALIDATION_FAILED", "CHANGES_REQUESTED", "REJECTED"];

/** All contributed text is rendered as React text nodes, so it is escaped. */
export function SubmissionDetail({ id }: SubmissionDetailProps) {
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [sub, setSub] = useState<DatasetSubmissionDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [downloadError, setDownloadError] = useState(false);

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

  // A large file is checked in the background after upload: refresh until it is done.
  const checking = sub?.status === "SUBMITTED";
  useEffect(() => {
    if (!token || !checking) return;
    let cancelled = false;
    const timer = setInterval(() => {
      fetchSubmission(token, id)
        .then((s) => {
          if (!cancelled && s.status !== "SUBMITTED") setSub(s);
        })
        .catch(() => {
          /* retried on the next tick */
        });
    }, VALIDATION_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [token, id, checking]);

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
          <AlertDescription>Could not load this submission.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!sub) {
    return <p className="mx-auto max-w-3xl p-4 text-sm text-muted-foreground md:p-6">Loading submission…</p>;
  }

  if (correcting) {
    return (
      <DatasetUploadForm
        heading="Upload corrected file"
        resubmissionOf={sub.id}
        initialValues={{
          title: sub.title,
          description: sub.description,
          institution: sub.institution,
          licence: sub.licence,
          country: sub.country,
          rightsStatement: sub.rights_statement,
          containsSensitive: sub.contains_sensitive,
        }}
      />
    );
  }

  const licenceLabel = LICENCES.find((l) => l.iri === sub.licence)?.label ?? sub.licence;
  const canCorrect = CORRECTABLE.includes(sub.status);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-2">
        <Link href="/contribute/dataset/mine" className="text-sm underline">
          My dataset submissions
        </Link>
        <h1 className="text-2xl font-semibold">{sub.title}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SubmissionStatusLabel status={sub.status} />
          <span className="text-sm text-muted-foreground">Submitted {formatDate(sub.created_at)}</span>
        </div>
        {sub.resubmission_of ? (
          <p className="text-sm">
            Corrects an earlier submission:{" "}
            <Link href={`/contribute/dataset/${sub.resubmission_of}`} className="underline">
              view the earlier submission
            </Link>
          </p>
        ) : null}
      </header>

      {checking ? (
        <Alert>
          <AlertDescription>
            This file is being checked. A large file can take several minutes; this page updates when the check is
            done.
          </AlertDescription>
        </Alert>
      ) : null}

      {sub.status === "REJECTED" && sub.rejection_reason ? (
        <Alert variant="destructive">
          <AlertDescription>
            <span className="font-semibold">Rejected by a moderator. Reason:</span>{" "}
            <span className="whitespace-pre-wrap">{sub.rejection_reason}</span>
          </AlertDescription>
        </Alert>
      ) : null}

      {sub.status === "CHANGES_REQUESTED" ? (
        <Alert>
          <AlertDescription>
            <span className="font-semibold">A moderator asked for changes. See the history below for the note.</span>
            {sub.review_comments?.length ? (
              <ul className="mt-2 list-disc pl-5">
                {sub.review_comments.map((c, i) => (
                  <li key={i}>
                    {c.subject ? <span className="break-all font-mono">{c.subject} </span> : null}
                    <span className="whitespace-pre-wrap">{c.comment}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {sub.status === "IMPORTED" ? (
        <Alert>
          <AlertDescription>
            This dataset has been published: its records are now part of the public catalog.
          </AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="ds-meta" className="flex flex-col gap-1">
        <h2 id="ds-meta" className="text-lg font-semibold">
          Details
        </h2>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Institution</dt>
          <dd>{sub.institution}</dd>
          <dt className="text-muted-foreground">Licence</dt>
          <dd>{licenceLabel}</dd>
          {sub.country ? (
            <>
              <dt className="text-muted-foreground">Country</dt>
              <dd>{countryName(sub.country)}</dd>
            </>
          ) : null}
          {sub.description ? (
            <>
              <dt className="text-muted-foreground">Description</dt>
              <dd className="whitespace-pre-wrap">{sub.description}</dd>
            </>
          ) : null}
          {sub.rights_statement ? (
            <>
              <dt className="text-muted-foreground">Rights statement</dt>
              <dd className="whitespace-pre-wrap">{sub.rights_statement}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Sensitive material</dt>
          <dd>{sub.contains_sensitive ? "Yes" : "No"}</dd>
        </dl>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={onDownload}>
            Download original
          </Button>
          {canCorrect ? (
            <Button type="button" onClick={() => setCorrecting(true)}>
              Upload corrected file
            </Button>
          ) : null}
        </div>
        {downloadError ? (
          <p role="alert" className="text-sm text-destructive">
            Could not download the file.
          </p>
        ) : null}
      </section>

      {sub.validation_report && !checking ? <ValidationReport report={sub.validation_report} status={sub.status} /> : null}

      {sub.status === "IMPORTED" && token ? <WithdrawalPanel id={sub.id} token={token} /> : null}

      <section aria-labelledby="ds-history" className="flex flex-col gap-2">
        <h2 id="ds-history" className="text-lg font-semibold">
          History
        </h2>
        <ol className="flex flex-col divide-y border">
          {sub.events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 p-3 text-sm">
              <span>
                <span className="font-medium">{STATUS_LABELS[e.to_status] ?? e.to_status}</span> by{" "}
                {e.actor ?? "the system"} on {formatDate(e.created_at)}
              </span>
              {e.note ? <span className="whitespace-pre-wrap text-muted-foreground">{e.note}</span> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
