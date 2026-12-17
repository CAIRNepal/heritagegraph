"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Suspense, useEffect, useMemo, useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage, isApiError } from "@/lib/api-client";
import { surfaceCard } from "@/lib/design";
import {
  ACCEPTED_TYPES,
  CONSENT_OPTIONS,
  LICENSE_OPTIONS,
  MAX_PHOTOS,
  buildPhotoForm,
  checkPhotos,
  parseRecordRef,
  photoEndpoint,
  type ConsentBasis,
  type PhotoDraft,
  type PhotoProblem,
  type PhotoProposalResult,
  type RecordRef,
} from "@/lib/record-photos";
import { cn } from "@/lib/utils";

interface PublicRecordSummary {
  name: string;
  class_label: string;
  media: unknown[];
  version?: { number: number } | null;
}

function useObjectUrls(files: File[]): string[] {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

function AddPhotosForm({ record }: { record: RecordRef }) {
  const t = useTranslations("contributePhotos");
  const { data: session } = useSession();
  const api = getPublicApiUrl();

  const [summary, setSummary] = useState<PublicRecordSummary | null>(null);
  const [drafts, setDrafts] = useState<PhotoDraft[]>([]);
  const [credit, setCredit] = useState("");
  const [license, setLicense] = useState<string>(LICENSE_OPTIONS[0].value);
  const [consentBasis, setConsentBasis] = useState<ConsentBasis | "">("");
  const [problems, setProblems] = useState<PhotoProblem[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PhotoProposalResult | null>(null);
  const previews = useObjectUrls(useMemo(() => drafts.map((d) => d.file), [drafts]));

  useEffect(() => {
    let alive = true;
    apiFetchJson<PublicRecordSummary>(`${api.replace(/\/$/, "")}/api/v1/cidoc/public/records/${record.ref}/`)
      .then((r) => alive && setSummary(r))
      .catch(() => alive && setSummary(null));
    return () => {
      alive = false;
    };
  }, [api, record.ref]);

  const has = (kind: PhotoProblem["kind"], index?: number) =>
    problems.some((p) => p.kind === kind && (index === undefined || ("index" in p && p.index === index)));

  function addFiles(list: FileList | null) {
    if (!list) return;
    const added = Array.from(list).map((file) => ({ file, altText: "", caption: "" }));
    setDrafts((d) => [...d, ...added].slice(0, MAX_PHOTOS));
    setProblems([]);
  }

  function update(index: number, patch: Partial<PhotoDraft>) {
    setDrafts((d) => d.map((x, i) => (i === index ? { ...x, ...patch } : x)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const meta = { license, credit, consentBasis };
    const found = checkPhotos(drafts, meta);
    setProblems(found);
    if (found.length > 0) return;
    setSending(true);
    try {
      const res = await apiFetchJson<PhotoProposalResult>(photoEndpoint(api, record), {
        method: "POST",
        headers: session?.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : undefined,
        body: buildPhotoForm(drafts, meta),
      });
      setResult(res);
      setDrafts([]);
    } catch (err) {
      if (isApiError(err) && err.status === 409) {
        setError(err.code === "record_not_published" ? t("errors.notPublished") : t("errors.pending"));
      } else {
        setError(getApiErrorMessage(err, t("errors.generic")));
      }
    } finally {
      setSending(false);
    }
  }

  if (result) {
    return (
      <div role="status" className={cn(surfaceCard, "space-y-3 p-6")}>
        <h2 className="font-serif text-2xl font-semibold">{t("sent.title")}</h2>
        <p>{t("sent.body", { count: result.photos.length, revision: result.revision_number })}</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link
              href={
                result.photos[0]
                  ? `/contribute/my-contributions/photo/${result.photos[0].media_id}?submitted=1`
                  : "/contribute/my-contributions"
              }
            >
              {t("sent.track")}
            </Link>
          </Button>
          <Button variant="outline" onClick={() => setResult(null)}>
            {t("sent.another")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-8">
      <section className={cn(surfaceCard, "space-y-2 p-5")} aria-labelledby="photo-record">
        <p className="text-sm text-muted-foreground">{t("record.label")}</p>
        <h2 id="photo-record" className="font-serif text-2xl font-semibold">
          {summary?.name ?? record.ref}
        </h2>
        {summary && (
          <p className="text-sm text-muted-foreground">
            {[
              summary.class_label,
              t("record.photos", { count: summary.media.length }),
              summary.version ? t("record.version", { number: summary.version.number }) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <p className="max-w-[65ch] text-sm">{t("record.howItWorks")}</p>
      </section>

      <section className="space-y-4" aria-labelledby="photo-files">
        <h2 id="photo-files" className="font-serif text-xl font-semibold">
          {t("files.title")}
        </h2>
        <Label
          htmlFor="photo-input"
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed p-8 text-center hover:bg-muted/40",
            has("no_files") && "border-destructive",
          )}
        >
          <HgIcon name="upload" size={28} />
          <span className="font-medium">{t("files.choose")}</span>
          <span className="text-sm text-muted-foreground">{t("files.hint", { max: MAX_PHOTOS })}</span>
        </Label>
        <input
          id="photo-input"
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          multiple
          className="sr-only"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {has("no_files") && <p className="text-sm text-destructive">{t("errors.noFiles")}</p>}

        {drafts.length > 0 && (
          <ul className="space-y-4">
            {drafts.map((d, i) => (
              <li key={`${d.file.name}-${i}`} className={cn(surfaceCard, "grid gap-4 p-4 sm:grid-cols-[10rem_minmax(0,1fr)]")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
                <img src={previews[i]} alt="" className="aspect-[4/3] w-full bg-muted object-cover" />
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="break-all text-sm text-muted-foreground">{d.file.name}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDrafts((all) => all.filter((_, j) => j !== i))}
                    >
                      {t("files.remove")}
                    </Button>
                  </div>
                  {has("type", i) && <p className="text-sm text-destructive">{t("errors.type")}</p>}
                  {has("size", i) && <p className="text-sm text-destructive">{t("errors.size")}</p>}
                  <div className="space-y-1.5">
                    <Label htmlFor={`alt-${i}`}>{t("files.alt")}</Label>
                    <Input
                      id={`alt-${i}`}
                      value={d.altText}
                      maxLength={500}
                      aria-invalid={has("alt", i)}
                      aria-describedby={`alt-${i}-hint`}
                      onChange={(e) => update(i, { altText: e.target.value })}
                    />
                    <p id={`alt-${i}-hint`} className={cn("text-xs", has("alt", i) ? "text-destructive" : "text-muted-foreground")}>
                      {t("files.altHint")}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`caption-${i}`}>{t("files.caption")}</Label>
                    <Textarea
                      id={`caption-${i}`}
                      rows={2}
                      value={d.caption}
                      onChange={(e) => update(i, { caption: e.target.value })}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-5" aria-labelledby="photo-rights">
        <h2 id="photo-rights" className="font-serif text-xl font-semibold">
          {t("rights.title")}
        </h2>
        <div className="space-y-1.5">
          <Label htmlFor="photo-credit">{t("rights.credit")}</Label>
          <Input
            id="photo-credit"
            value={credit}
            maxLength={255}
            aria-invalid={has("credit")}
            onChange={(e) => setCredit(e.target.value)}
          />
          <p className={cn("text-xs", has("credit") ? "text-destructive" : "text-muted-foreground")}>
            {t("rights.creditHint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="photo-license">{t("rights.license")}</Label>
          <select
            id="photo-license"
            value={license}
            onChange={(e) => setLicense(e.target.value)}
            className="h-9 w-full border bg-background px-3 text-sm"
          >
            {LICENSE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">{t("rights.licenseHint")}</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("rights.consent")}</legend>
          <RadioGroup
            value={consentBasis}
            onValueChange={(v) => setConsentBasis(v as ConsentBasis)}
            aria-invalid={has("consent")}
          >
            {CONSENT_OPTIONS.map((c) => (
              <div key={c} className="flex items-start gap-2">
                <RadioGroupItem id={`consent-${c}`} value={c} className="mt-0.5" />
                <Label htmlFor={`consent-${c}`} className="font-normal leading-snug">
                  {t(`rights.consentOptions.${c}`)}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {has("consent") && <p className="text-sm text-destructive">{t("errors.consent")}</p>}
        </fieldset>
      </section>

      {error && (
        <p role="alert" className="border border-destructive p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {problems.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          {t("errors.fix")}
        </p>
      )}
      <Button type="submit" disabled={sending}>
        {sending ? t("submit.sending") : t("submit.label", { count: drafts.length })}
      </Button>
    </form>
  );
}

function AddPhotosInner() {
  const t = useTranslations("contributePhotos");
  const params = useSearchParams();
  const record = parseRecordRef(params.get("record"));
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <header className="space-y-2">
        <h1 className="font-serif text-4xl font-semibold">{t("title")}</h1>
        <p className="max-w-[65ch] text-muted-foreground">{t("intro")}</p>
      </header>
      {record ? (
        <AddPhotosForm record={record} />
      ) : (
        <p role="alert" className={cn(surfaceCard, "p-5")}>
          {t("errors.noRecord")}{" "}
          <Link href="/contribute/improve" className="underline underline-offset-4">
            {t("errors.findRecord")}
          </Link>
        </p>
      )}
    </div>
  );
}

export default function AddPhotosClient() {
  return (
    <Suspense>
      <AddPhotosInner />
    </Suspense>
  );
}
