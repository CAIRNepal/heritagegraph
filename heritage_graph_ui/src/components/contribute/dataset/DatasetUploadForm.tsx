"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ContributorTermsDialog } from "@/components/contribute/contributor-terms-dialog";
import { fetchContributorConsent, type ContributorConsent } from "@/lib/contributor-consent";
import { fetchSubmission } from "@/lib/dataset-submission/api";
import { LICENCES } from "@/lib/dataset-submission/constants";
import { countryName } from "@/lib/dataset-submission/country";
import { useLocalCheck } from "@/lib/dataset-submission/local-check/use-local-check";
import { isTurtleFilename, uploadDatasetSubmission, type UploadProgress } from "@/lib/dataset-submission/upload";
import type { DatasetSubmission } from "@/lib/dataset-submission/types";

import { DatasetRequirements } from "./DatasetRequirements";
import { ValidationReport } from "./ValidationReport";

export interface DatasetUploadInitialValues {
  title: string;
  description: string;
  institution: string;
  licence: string;
  country?: string;
  rightsStatement: string;
  containsSensitive: boolean;
}

interface DatasetUploadFormProps {
  /** Prefill the metadata (used when correcting an earlier submission). */
  initialValues?: DatasetUploadInitialValues;
  /** Id of the failed or rejected submission this upload corrects. */
  resubmissionOf?: string;
  heading?: string;
}

/** How often to ask whether a background validation has finished. */
export const VALIDATION_POLL_MS = 3000;

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DatasetUploadForm({ initialValues, resubmissionOf, heading }: DatasetUploadFormProps = {}) {
  const { data: session } = useSession();
  const t = useTranslations("datasetUpload");
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [institution, setInstitution] = useState(initialValues?.institution ?? "");
  const [licence, setLicence] = useState(initialValues?.licence ?? "");
  const [country, setCountry] = useState(initialValues?.country ?? "");
  const [rightsStatement, setRightsStatement] = useState(initialValues?.rightsStatement ?? "");
  const [containsSensitive, setContainsSensitive] = useState(initialValues?.containsSensitive ?? false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<DatasetSubmission | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [validatingSeconds, setValidatingSeconds] = useState(0);
  /** Id of a stored submission the server is still checking in the background. */
  const [queuedId, setQueuedId] = useState<string | null>(null);
  const [consent, setConsent] = useState<ContributorConsent | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const accessToken = session?.accessToken;
  // The file is checked in the browser as soon as it is chosen.
  const check = useLocalCheck(file && isTurtleFilename(file.name) ? file : null);
  const blocked = check.kind === "checking" || check.kind === "failed";

  // Once every byte is sent the server checks the file: inside the request for a
  // small file, in the background for a large one (status SUBMITTED until done).
  // Count the seconds across both so the page visibly works.
  const sent = progress !== null && progress.total > 0 && progress.loaded >= progress.total;
  const validating = (loading && sent) || queuedId !== null;
  useEffect(() => {
    if (!validating) return;
    setValidatingSeconds(0);
    const id = setInterval(() => setValidatingSeconds((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [validating]);

  // A large file was stored before being checked: ask until the check is done.
  useEffect(() => {
    if (!queuedId || !accessToken) return;
    let cancelled = false;
    const id = setInterval(() => {
      fetchSubmission(accessToken, queuedId)
        .then((latest) => {
          if (cancelled || latest.status === "SUBMITTED") return;
          setQueuedId(null);
          setSubmission(latest);
        })
        .catch(() => {
          /* a dropped poll is retried on the next tick */
        });
    }, VALIDATION_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [queuedId, accessToken]);

  function onFileChange(next: File | null) {
    setFile(next);
    setSubmission(null);
    setFileError(next && !isTurtleFilename(next.name) ? "Only .ttl (Turtle) files are accepted." : null);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) return setFileError("Choose a .ttl file.");
    if (!isTurtleFilename(file.name)) return setFileError("Only .ttl (Turtle) files are accepted.");
    if (!accessToken) return setError("You need to be signed in to upload.");
    if (blocked) return;
    void upload(file, accessToken);
  }

  async function upload(chosen: File, token: string) {
    setLoading(true);
    setSubmission(null);
    setQueuedId(null);
    setProgress({ loaded: 0, total: chosen.size });
    const result = await uploadDatasetSubmission({
      accessToken: token,
      file: chosen,
      title,
      description,
      institution,
      licence,
      country,
      rightsStatement,
      containsSensitive,
      resubmissionOf,
      onProgress: setProgress,
    });
    setLoading(false);
    if (result.kind === "success") {
      if (result.submission.status === "SUBMITTED") return setQueuedId(result.submission.id);
      setProgress(null);
      return setSubmission(result.submission);
    }
    setProgress(null);
    // The server decides whether the terms are accepted. Refused for that reason:
    // show them, and on "I agree" send the same upload again.
    if (result.kind === "error" && result.status === 403 && /contributor terms/i.test(result.message)) {
      try {
        setConsent(await fetchContributorConsent(token));
        return setTermsOpen(true);
      } catch {
        /* fall through to the plain message */
      }
    }
    setError(result.message);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold">{heading ?? "Upload a dataset (Turtle)"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload one .ttl file. It is checked straight away (large files in the background) and, if valid, waits for
          a moderator.
        </p>
        {resubmissionOf ? null : (
          <p className="mt-1 text-sm">
            <Link href="/contribute/dataset/mine" className="underline">
              My dataset submissions
            </Link>
          </p>
        )}
      </header>

      <DatasetRequirements />

      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-title">Title *</Label>
          <Input id="ds-title" required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-description">Description</Label>
          <Textarea id="ds-description" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-institution">Institution *</Label>
          <Input id="ds-institution" required value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={300} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-licence">Licence *</Label>
          <select
            id="ds-licence"
            required
            value={licence}
            onChange={(e) => setLicence(e.target.value)}
            className="border-input h-9 w-full border bg-transparent px-3 text-sm"
          >
            <option value="">Choose a licence</option>
            {LICENCES.map((l) => (
              <option key={l.iri} value={l.iri}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-country">{t("country")}</Label>
          <Input
            id="ds-country"
            value={country}
            onChange={(e) => setCountry(e.target.value.toUpperCase())}
            maxLength={2}
            aria-describedby="ds-country-hint"
            className="w-24"
          />
          <p id="ds-country-hint" className="text-sm text-muted-foreground">
            {country.length === 2 ? countryName(country) : t("countryHint")}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-rights">Rights statement (optional)</Label>
          <Textarea id="ds-rights" value={rightsStatement} onChange={(e) => setRightsStatement(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Checkbox
              id="ds-sensitive"
              checked={containsSensitive}
              onCheckedChange={(v) => setContainsSensitive(v === true)}
            />
            <Label htmlFor="ds-sensitive">This dataset contains sensitive material</Label>
          </div>
          <p className="text-sm text-muted-foreground">
            Sensitive datasets cannot be published in this version. You can still upload one, but a moderator will not be
            able to approve it.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ds-file">Turtle file (.ttl) *</Label>
          <Input
            id="ds-file"
            type="file"
            accept=".ttl"
            onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
          />
          {fileError ? <p className="text-sm text-destructive">{fileError}</p> : null}
        </div>

        {check.kind === "checking" ? (
          <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
            <Progress aria-label={t("localCheck.label")} className="animate-pulse" value={100} />
            <p className="text-sm text-muted-foreground">{t(`localCheck.${check.stage}`)}</p>
          </div>
        ) : null}
        {check.kind === "unavailable" ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t("localCheck.unavailable")}
          </p>
        ) : null}
        {check.kind === "failed" ? (
          <Alert variant="destructive">
            <AlertDescription>
              {check.problem
                ? t(`localCheck.${check.problem.code}`, {
                    format: check.problem.code === "notTurtle" ? check.problem.format : "",
                    size: check.problem.code === "tooLarge" ? formatMb(check.problem.limit) : "",
                    limit: check.problem.code === "tooManyTriples" ? check.problem.limit : 0,
                  })
                : t("localCheck.failed")}
            </AlertDescription>
          </Alert>
        ) : null}
        {check.kind === "passed" ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t("localCheck.passed")}
          </p>
        ) : null}
        {/* Replaced by the server's report once the file has been sent. */}
        {!submission && (check.kind === "passed" || check.kind === "failed") && check.report ? (
          <ValidationReport report={check.report} />
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {(loading || queuedId) && progress ? (
          <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
            {queuedId ? (
              <>
                <Progress aria-label="Validating" className="animate-pulse" value={100} />
                <p className="text-sm text-muted-foreground">
                  Your file is saved and being checked… {validatingSeconds}s. A large file can take several minutes. You
                  can leave this page: the result will appear under{" "}
                  <Link href={`/contribute/dataset/${queuedId}`} className="underline">
                    this submission
                  </Link>
                  .
                </p>
              </>
            ) : sent ? (
              <>
                <Progress aria-label="Validating" className="animate-pulse" value={100} />
                <p className="text-sm text-muted-foreground">
                  Upload complete. Validating on the server… {validatingSeconds}s. Large files can take a minute or more;
                  keep this page open.
                </p>
              </>
            ) : (
              <>
                <Progress
                  aria-label="Uploading"
                  value={progress.total ? Math.round((progress.loaded / progress.total) * 100) : 0}
                />
                <p className="text-sm text-muted-foreground">
                  Uploading {formatMb(progress.loaded)} of {formatMb(progress.total)} (
                  {progress.total ? Math.round((progress.loaded / progress.total) * 100) : 0}%)
                </p>
              </>
            )}
          </div>
        ) : null}

        <div>
          <Button type="submit" disabled={loading || queuedId !== null || blocked}>
            {loading || queuedId ? "Uploading and validating…" : "Upload dataset"}
          </Button>
        </div>
      </form>

      {termsOpen ? (
        <ContributorTermsDialog
          open={termsOpen}
          consent={consent}
          token={accessToken}
          onOpenChange={setTermsOpen}
          onAccepted={(next) => {
            setConsent(next);
            setTermsOpen(false);
            if (file && accessToken) void upload(file, accessToken);
          }}
        />
      ) : null}

      {submission ? (
        <ValidationReport report={submission.validation_report} status={submission.status} />
      ) : null}
    </div>
  );
}
