"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { fieldErrors, request, useLoad } from "./api";
import { appendRights, AuthImage, Empty, EMPTY_RIGHTS, fileProblem, Loaded, PhotoField, PhotoRights, Section, useSubmit, type Rights } from "./common";

export interface QueuedPhoto {
  key: string;
  file: File;
  rights: Rights;
  error?: string;
}

export function queuedPhoto(file: File, rights: Rights): QueuedPhoto {
  return { key: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`, file, rights };
}

/** One request per photo, so one bad file does not lose the others. Returns the failures. */
export async function uploadRecordPhotos(token: string, entityId: string, photos: QueuedPhoto[]): Promise<QueuedPhoto[]> {
  const failed: QueuedPhoto[] = [];
  for (const photo of photos) {
    const form = new FormData();
    form.append("file", photo.file, photo.file.name);
    appendRights(form, photo.rights);
    try {
      await request(token, `records/${entityId}/photos/`, "POST", form);
    } catch (error) {
      failed.push({ ...photo, error: Object.values(fieldErrors(error)).join(" ") || "network" });
    }
  }
  return failed;
}

/** Choose photos and answer the licence and consent questions for each. */
export function PhotoQueue({ value, onChange, onDraft }: { value: QueuedPhoto[]; onChange: (next: QueuedPhoto[]) => void; onDraft?: (unfinished: boolean) => void }) {
  const t = useTranslations("contributorSupport.recordPhotos");
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState<Rights>(EMPTY_RIGHTS);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const pick = (next: File | null) => {
    setFile(next);
    onDraft?.(next !== null);
  };
  const add = () => {
    const missing: Record<string, string> = {};
    if (!rights.alt_text.trim()) missing.alt_text = t("required");
    if (!rights.credit.trim()) missing.credit = t("required");
    if (!rights.consent_basis) missing.consent_basis = t("required");
    setErrors(missing);
    if (!file || fileProblem(file) || Object.keys(missing).length) return;
    onChange([...value, queuedPhoto(file, rights)]);
    pick(null);
    setRights({ ...rights, alt_text: "" });
  };

  return (
    <div className="space-y-4">
      {value.length > 0 && (
        <ul className="divide-y divide-border border border-border">
          {value.map((p) => (
            <li key={p.key} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="break-all text-sm font-medium">{p.rights.alt_text}</p>
                <p className="break-all text-xs text-muted-foreground">{p.file.name}</p>
                {p.error ? (
                  <p role="alert" className="text-sm text-destructive">
                    {p.error === "network" ? t("failed") : p.error}
                  </p>
                ) : null}
              </div>
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => onChange(value.filter((x) => x.key !== p.key))}>
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PhotoField file={file} onChange={pick} />
      {file ? (
        <>
          <PhotoRights value={rights} onChange={setRights} errors={errors} />
          <Button type="button" variant="outline" className="min-h-11" onClick={add}>
            {t("queue")}
          </Button>
        </>
      ) : null}
    </div>
  );
}

interface AttachedPhotos {
  accepting: boolean;
  record_name: string;
  results: { media_id: number; alt_text: string; credit: string; rendition_path: string }[];
}

/** Photos of a record that is still waiting for review, with upload and retry. */
export function NewRecordPhotos({ entityId, initial = [] }: { entityId: string; initial?: QueuedPhoto[] }) {
  const t = useTranslations("contributorSupport.recordPhotos");
  const state = useLoad<AttachedPhotos>(`records/${entityId}/photos/`);
  const submit = useSubmit();
  const [queue, setQueue] = useState<QueuedPhoto[]>(initial);

  const send = () =>
    submit.run(async (token) => {
      const failed = await uploadRecordPhotos(token, entityId, queue);
      setQueue(failed);
      state.reload();
    });

  return (
    <Section icon="upload" title={t("title")} hint={t("hint")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) => (
          <div className="space-y-4">
            {data.results.length === 0 ? (
              <Empty icon="upload">{t("none")}</Empty>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {data.results.map((p) => (
                  <li key={p.media_id} className="border border-border">
                    <AuthImage path={p.rendition_path} alt={p.alt_text} className="aspect-[4/3] w-full" />
                    <div className="p-3">
                      <p className="text-sm">{p.alt_text}</p>
                      <p className="text-xs text-muted-foreground">{p.credit}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {data.accepting ? (
              <>
                <PhotoQueue value={queue} onChange={setQueue} />
                {queue.some((p) => p.error) ? (
                  <p role="alert" className="border border-destructive p-3 text-sm text-destructive">
                    {t("someFailed")}
                  </p>
                ) : null}
                {submit.feedback}
                {queue.length > 0 ? (
                  <Button type="button" className="min-h-11" disabled={submit.sending} onClick={() => void send()}>
                    {submit.sending ? t("sending") : queue.some((p) => p.error) ? t("retry") : t("send", { count: queue.length })}
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("closed")}</p>
            )}
          </div>
        )}
      </Loaded>
    </Section>
  );
}
