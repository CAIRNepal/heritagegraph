"use client";

import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { ContributorTermsDialog } from "@/components/contribute/contributor-terms-dialog";
import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiErrorMessage, isApiError } from "@/lib/api-client";
import { fetchContributorConsent, type ContributorConsent } from "@/lib/contributor-consent";
import { ACCEPTED_TYPES, CONSENT_OPTIONS, LICENSE_OPTIONS, MAX_PHOTO_BYTES } from "@/lib/record-photos";
import { cn } from "@/lib/utils";

import { fieldErrors, supportUrl, useToken, type LoadState } from "./api";

export const control = "min-h-11 w-full border border-input bg-background px-3 text-base md:text-sm";

export function PageShell({ icon, title, intro, children }: { icon: HgIconName; title: string; intro: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8">
      <header className="flex items-start gap-4 border-b border-border pb-6">
        <span className="flex size-14 shrink-0 items-center justify-center border border-primary text-primary">
          <HgIcon name={icon} size={30} />
        </span>
        <div className="min-w-0 space-y-2">
          <h1 className="font-serif text-3xl font-semibold md:text-4xl">{title}</h1>
          <p className="max-w-[60ch] text-muted-foreground">{intro}</p>
        </div>
      </header>
      {children}
    </div>
  );
}

export function Section({ icon, title, hint, children }: { icon: HgIconName; title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border border-border bg-card">
      <div className="flex items-start gap-3 border-b border-border px-4 py-3">
        <HgIcon name={icon} size={22} className="mt-1 shrink-0 text-primary" />
        <div className="min-w-0">
          <h2 id={id} className="font-serif text-xl font-semibold">
            {title}
          </h2>
          {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
        </div>
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

export function Empty({ icon, children }: { icon: HgIconName; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 border border-dashed border-border px-4 py-8 text-center">
      <HgIcon name={icon} size={32} className="text-muted-foreground" />
      <p className="max-w-[45ch] text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

/** Loading skeleton, permission refusal or failure; the content once ready. */
export function Loaded<T>({ state, onRetry, children }: { state: LoadState<T>; onRetry: () => void; children: (data: T) => ReactNode }) {
  const t = useTranslations("contributorSupport.states");
  if (state.status === "ready") return <>{children(state.data)}</>;
  if (state.status === "loading") {
    return (
      <div role="status" aria-label={t("loading")} className="space-y-3">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-11 w-1/2" />
      </div>
    );
  }
  const denied = state.status === "denied";
  return (
    <div role="alert" className="space-y-3 border border-destructive p-4">
      <p className="font-medium">{denied ? t("deniedTitle") : t("errorTitle")}</p>
      <p className="text-sm text-muted-foreground">{denied ? t("denied") : t("error")}</p>
      {!denied && (
        <Button type="button" variant="outline" className="min-h-11" onClick={onRetry}>
          {t("retry")}
        </Button>
      )}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export interface Choice<V extends string> {
  value: V;
  label: string;
  hint?: string;
  icon?: HgIconName;
  disabled?: boolean;
}

/** Radio cards: the whole card is the 44px target. */
export function Choices<V extends string>({ legend, value, options, onChange, error }: { legend: string; value: V | ""; options: Choice<V>[]; onChange: (value: V) => void; error?: string }) {
  const name = useId();
  return (
    <fieldset className="space-y-2">
      <legend className="pb-1 text-sm font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
              value === o.value ? "border-primary bg-primary/10" : "border-border",
              o.disabled && "cursor-not-allowed opacity-50",
            )}
          >
            <input type="radio" name={name} className="mt-1 accent-primary" checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-medium">
                {o.icon ? <HgIcon name={o.icon} size={18} /> : null}
                {o.label}
              </span>
              {o.hint ? <span className="block text-xs text-muted-foreground">{o.hint}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function usePreview(file: File | null): string | undefined {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : undefined), [file]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

export function fileProblem(file: File): "type" | "size" | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return "type";
  return file.size > MAX_PHOTO_BYTES ? "size" : null;
}

export function PhotoField({ file, onChange, error }: { file: File | null; onChange: (file: File | null) => void; error?: string }) {
  const t = useTranslations("contributorSupport.photo");
  const id = useId();
  const preview = usePreview(file);
  const problem = file ? fileProblem(file) : null;
  const shown = problem ? t(problem) : error;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className={cn("flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 border border-dashed p-4 text-center hover:bg-muted/40 has-[:focus-visible]:outline-2", shown ? "border-destructive" : "border-border")}>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob preview
          <img src={preview} alt="" className="max-h-56 w-full object-contain" />
        ) : (
          <HgIcon name="upload" size={28} className="text-primary" />
        )}
        <span className="text-sm font-medium">{file ? t("change") : t("add")}</span>
        <input
          id={id}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          className="sr-only"
          onChange={(e) => {
            onChange(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
      </label>
      {file ? (
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => onChange(null)}>
          {t("remove")}
        </Button>
      ) : null}
      {shown ? (
        <p role="alert" className="text-sm text-destructive">
          {shown}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">{t("locationRemoved")}</p>
      )}
    </div>
  );
}

export interface Rights {
  license: string;
  credit: string;
  consent_basis: string;
  alt_text: string;
}

export const EMPTY_RIGHTS: Rights = { license: LICENSE_OPTIONS[0].value, credit: "", consent_basis: "", alt_text: "" };

export function appendRights(form: FormData, rights: Rights) {
  for (const [key, value] of Object.entries(rights)) form.append(key, value.trim());
}

export function PhotoRights({ value, onChange, errors, withAlt = true }: { value: Rights; onChange: (next: Rights) => void; errors: Record<string, string>; withAlt?: boolean }) {
  const t = useTranslations("contributorSupport.photo");
  const consent = useTranslations("contributePhotos.rights.consentOptions");
  const set = (patch: Partial<Rights>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-4">
      {withAlt && (
        <Field label={t("alt")} hint={t("altHint")} error={errors.alt_text}>
          {(id) => <Input id={id} className="min-h-11" maxLength={500} value={value.alt_text} onChange={(e) => set({ alt_text: e.target.value })} />}
        </Field>
      )}
      <Field label={t("credit")} hint={t("creditHint")} error={errors.credit}>
        {(id) => <Input id={id} className="min-h-11" maxLength={255} value={value.credit} onChange={(e) => set({ credit: e.target.value })} />}
      </Field>
      <Field label={t("license")} hint={t("licenseHint")} error={errors.license}>
        {(id) => (
          <select id={id} className={control} value={value.license} onChange={(e) => set({ license: e.target.value })}>
            {LICENSE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Choices
        legend={t("consent")}
        value={value.consent_basis}
        options={CONSENT_OPTIONS.map((c) => ({ value: c as string, label: consent(c) }))}
        onChange={(consent_basis) => set({ consent_basis })}
        error={errors.consent_basis}
      />
    </div>
  );
}

/** A private photo fetched with the viewer's token and shown from a local blob. */
export function AuthImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const t = useTranslations("contributorSupport.photo");
  const token = useToken();
  const checking = useSession().status === "loading";
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // Approved photos of public records load for visitors too.
    if (checking) return;
    let made: string | undefined;
    let live = true;
    const full = path.startsWith("/") ? supportUrl("").replace(/\/api\/v1\/contribute-support\/$/, "") + path : supportUrl(path);
    fetch(full, { headers: token ? { Authorization: `Bearer ${token}` } : undefined })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        made = URL.createObjectURL(blob);
        if (live) setUrl(made);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path, token, checking]);
  if (failed) return <div className={cn("flex items-center justify-center bg-muted p-2 text-xs text-muted-foreground", className)}>{t("unavailable")}</div>;
  if (!url) return <Skeleton className={className} />;
  // eslint-disable-next-line @next/next/no-img-element -- a local blob of a private file
  return <img src={url} alt={alt} className={cn("bg-muted object-contain", className)} />;
}

/**
 * One way to send a form: field errors from the server, a visible failure with
 * the form left as it was, and the contributor terms when they are due.
 */
export function useSubmit() {
  const t = useTranslations("contributorSupport.states");
  const token = useToken();
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [consent, setConsent] = useState<ContributorConsent | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);

  async function run(action: (token: string) => Promise<void>): Promise<boolean> {
    if (!token) return false;
    setSending(true);
    setErrors({});
    setMessage(null);
    try {
      await action(token);
      return true;
    } catch (error) {
      if (isApiError(error) && error.code === "contributor_terms_required") {
        setConsent(await fetchContributorConsent(token).catch(() => null));
        setTermsOpen(true);
      } else {
        const fields = fieldErrors(error);
        setErrors(fields);
        setMessage(Object.keys(fields).length ? (fields.detail ?? fields.file ?? t("fix")) : getApiErrorMessage(error, t("error")));
      }
      return false;
    } finally {
      setSending(false);
    }
  }

  const feedback = (
    <>
      {message ? (
        <p role="alert" className="border border-destructive p-3 text-sm text-destructive">
          {message}
        </p>
      ) : null}
      <ContributorTermsDialog
        open={termsOpen}
        consent={consent}
        token={token}
        onOpenChange={setTermsOpen}
        onAccepted={() => {
          setTermsOpen(false);
          setMessage(t("termsAccepted"));
        }}
      />
    </>
  );
  return { run, sending, errors, setErrors, feedback };
}
