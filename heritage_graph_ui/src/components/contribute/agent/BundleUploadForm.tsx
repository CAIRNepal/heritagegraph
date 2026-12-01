"use client";

import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { AlertCircle, CheckCircle2, FolderUp, Upload } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  ALLOWED_BUNDLE_FILES,
  DEFAULT_LICENSE,
  LICENSE_CHOICES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
} from "@/lib/agent-contribution/constants";
import { uploadBundle } from "@/lib/agent-contribution/upload";
import { baseName, precheckFiles, type PrecheckIssue } from "@/lib/agent-contribution/validate";
import type { BundleUploadResult } from "@/lib/agent-contribution/types";

/** Files from a dropped DataTransfer, descending into dropped folders. */
async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject)
      );
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject)
        );
        if (batch.length === 0) break;
        for (const child of batch) await walk(child);
      }
    }
  };
  const entries = Array.from(dt.items ?? [])
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => Boolean(e));
  if (entries.length > 0) {
    for (const e of entries) await walk(e);
    return out;
  }
  return Array.from(dt.files);
}

export function BundleUploadForm() {
  const t = useTranslations("agentContribute.upload");
  const { data: session } = useSession();
  const uid = useId();
  const folderRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [license, setLicense] = useState<string>(DEFAULT_LICENSE);
  const [title, setTitle] = useState("");
  const [rights, setRights] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [sensitivity, setSensitivity] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BundleUploadResult | null>(null);
  const [networkError, setNetworkError] = useState(false);

  const issues = useMemo(() => (files.length ? precheckFiles(files) : []), [files]);
  const accessToken = session?.accessToken;
  const canSubmit =
    files.length > 0 &&
    issues.length === 0 &&
    rights &&
    reviewed &&
    sensitivity &&
    Boolean(accessToken) &&
    !busy;

  function select(next: File[]) {
    setFiles(next);
    setResult(null);
    setNetworkError(false);
  }

  function issueText(i: PrecheckIssue): string {
    switch (i.code) {
      case "empty":
        return t("issue.empty");
      case "too_many":
        return t("issue.too_many", { max: i.max });
      case "too_large":
        return t("issue.too_large", { maxMb: i.maxMb });
      case "name_not_allowed":
        return t("issue.name_not_allowed", { name: i.name });
      case "duplicate_name":
        return t("issue.duplicate_name", { name: i.name });
      case "missing_bundle":
        return t("issue.missing_bundle", { name: i.name });
      case "zip_mixed":
        return t("issue.zip_mixed");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !accessToken) return;
    setBusy(true);
    setResult(null);
    setNetworkError(false);
    try {
      setResult(await uploadBundle({ accessToken, files, license, title }));
    } catch {
      setNetworkError(true);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    select([]);
    setRights(false);
    setReviewed(false);
    setSensitivity(false);
    setTitle("");
    if (folderRef.current) folderRef.current.value = "";
    if (filesRef.current) filesRef.current.value = "";
  }

  if (result?.kind === "success") {
    return (
      <section className="space-y-3" aria-labelledby={`${uid}-h`}>
        <h2 id={`${uid}-h`} className="text-lg font-semibold">
          {t("heading")}
        </h2>
        <Alert>
          <CheckCircle2 aria-hidden />
          <AlertTitle>{t("successTitle")}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{t("successBody")}</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href={`/contribute/projects/${result.data.project_slug}`}>
                  {t("successLink")}
                </Link>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={reset}>
                {t("uploadAnother")}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </section>
    );
  }

  const statusMessage = (() => {
    if (networkError) return t("errNetwork");
    switch (result?.kind) {
      case "unauthorized":
        return t("err401");
      case "forbidden":
        return t("err403");
      case "rate_limited":
        return t("err429");
      case "failed":
        return t("errGeneric", { status: result.status });
      default:
        return null;
    }
  })();

  return (
    <section className="space-y-4" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t("limits", {
          files: MAX_UPLOAD_FILES,
          mb: MAX_UPLOAD_BYTES / (1024 * 1024),
          names: ALLOWED_BUNDLE_FILES.join(", "),
        })}
      </p>

      <form onSubmit={onSubmit} className="space-y-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void filesFromDrop(e.dataTransfer).then(select);
          }}
          className={cn(
            "flex flex-col items-center gap-3 border border-dashed border-border bg-card p-6 text-center transition-colors",
            dragging && "border-primary bg-primary/5"
          )}
        >
          <Upload className="size-6 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">{t("dropLabel")}</p>
          <p className="text-xs text-muted-foreground">{t("dropHint")}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => folderRef.current?.click()}
            >
              <FolderUp className="size-4" aria-hidden />
              {t("pickFolder")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => filesRef.current?.click()}
            >
              {t("pickFiles")}
            </Button>
          </div>
          <input
            ref={folderRef}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label={t("pickFolder")}
            // @ts-expect-error webkitdirectory is non-standard but widely supported
            webkitdirectory=""
            multiple
            onChange={(e) => select(Array.from(e.target.files ?? []))}
          />
          <input
            ref={filesRef}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label={t("pickFiles")}
            multiple
            accept=".json,.nq,.ttl,.zip"
            onChange={(e) => select(Array.from(e.target.files ?? []))}
          />
        </div>

        {files.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {t("selected")} ({files.length})
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={reset}>
                {t("remove")}
              </Button>
            </div>
            <ul className="space-y-0.5 font-mono text-xs text-muted-foreground" translate="no">
              {files.map((f, i) => (
                <li key={`${baseName(f)}-${i}`}>{baseName(f)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {issues.length > 0 ? (
          <Alert variant="destructive" role="alert">
            <AlertCircle aria-hidden />
            <AlertTitle>{t("checkIssues")}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-0.5 pl-4">
                {issues.map((i, n) => (
                  <li key={n}>{issueText(i)}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-title`}>{t("titleLabel")}</Label>
            <Input
              id={`${uid}-title`}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-license`}>{t("licenseLabel")}</Label>
            <Select value={license} onValueChange={setLicense}>
              <SelectTrigger id={`${uid}-license`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LICENSE_CHOICES.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t("confirmHeading")}</legend>
          {[
            { key: "rights", checked: rights, set: setRights, label: t("confirmRights") },
            {
              key: "reviewed",
              checked: reviewed,
              set: setReviewed,
              label: t("confirmReviewed"),
            },
            {
              key: "sensitivity",
              checked: sensitivity,
              set: setSensitivity,
              label: t("confirmSensitivity"),
            },
          ].map((c) => (
            <div key={c.key} className="flex items-start gap-2">
              <Checkbox
                id={`${uid}-${c.key}`}
                checked={c.checked}
                onCheckedChange={(v) => c.set(v === true)}
                className="mt-0.5"
              />
              <Label htmlFor={`${uid}-${c.key}`} className="leading-snug font-normal">
                {c.label}
                {c.key === "rights" ? (
                  <>
                    {" "}
                    <Link
                      href="/terms"
                      target="_blank"
                      className="text-primary underline underline-offset-2"
                    >
                      {t("termsLink")}
                    </Link>
                  </>
                ) : null}
              </Label>
            </div>
          ))}
        </fieldset>

        {statusMessage ? (
          <Alert variant="destructive" role="alert">
            <AlertCircle aria-hidden />
            <AlertDescription>{statusMessage}</AlertDescription>
          </Alert>
        ) : null}

        {result?.kind === "conflict" ? (
          <Alert variant="destructive" role="alert">
            <AlertCircle aria-hidden />
            <AlertDescription className="space-y-1">
              <p>{result.detail || t("err409")}</p>
              {result.existingProjectId ? (
                <p>{t("err409Existing", { id: result.existingProjectId })}</p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {result?.kind === "invalid" ? (
          <Alert variant="destructive" role="alert">
            <AlertCircle aria-hidden />
            <AlertTitle>{t("serverErrors")}</AlertTitle>
            <AlertDescription>
              {result.errors.length === 0 ? (
                <p>{t("errNoErrors")}</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-4">
                  {result.errors.map((er, n) => (
                    <li key={n}>
                      {er.file ? (
                        <span className="font-mono" translate="no">
                          {er.file}:{" "}
                        </span>
                      ) : null}
                      {er.message}
                    </li>
                  ))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        ) : null}

        {!accessToken ? (
          <p className="text-sm text-muted-foreground">{t("needSession")}</p>
        ) : null}

        <Button type="submit" disabled={!canSubmit}>
          {busy ? t("submitting") : t("submit")}
        </Button>
      </form>
    </section>
  );
}
