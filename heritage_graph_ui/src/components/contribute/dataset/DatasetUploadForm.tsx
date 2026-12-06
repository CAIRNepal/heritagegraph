"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ContributorTermsDialog } from "@/components/contribute/contributor-terms-dialog";
import { fetchContributorConsent, type ContributorConsent } from "@/lib/contributor-consent";
import { LICENCES } from "@/lib/dataset-submission/constants";
import { isTurtleFilename, uploadDatasetSubmission } from "@/lib/dataset-submission/upload";
import type { DatasetSubmission } from "@/lib/dataset-submission/types";

import { DatasetRequirements } from "./DatasetRequirements";
import { ValidationReport } from "./ValidationReport";

export interface DatasetUploadInitialValues {
  title: string;
  description: string;
  institution: string;
  licence: string;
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

export function DatasetUploadForm({ initialValues, resubmissionOf, heading }: DatasetUploadFormProps = {}) {
  const { data: session } = useSession();
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [institution, setInstitution] = useState(initialValues?.institution ?? "");
  const [licence, setLicence] = useState(initialValues?.licence ?? "");
  const [rightsStatement, setRightsStatement] = useState(initialValues?.rightsStatement ?? "");
  const [containsSensitive, setContainsSensitive] = useState(initialValues?.containsSensitive ?? false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<DatasetSubmission | null>(null);
  const [consent, setConsent] = useState<ContributorConsent | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const accessToken = session?.accessToken;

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
    void upload(file, accessToken);
  }

  async function upload(chosen: File, token: string) {
    setLoading(true);
    setSubmission(null);
    const result = await uploadDatasetSubmission({
      accessToken: token,
      file: chosen,
      title,
      description,
      institution,
      licence,
      rightsStatement,
      containsSensitive,
      resubmissionOf,
    });
    setLoading(false);
    if (result.kind === "success") return setSubmission(result.submission);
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
          Upload one .ttl file. It is checked straight away and, if valid, waits for a moderator.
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

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <div>
          <Button type="submit" disabled={loading}>
            {loading ? "Uploading and validating…" : "Upload dataset"}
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
