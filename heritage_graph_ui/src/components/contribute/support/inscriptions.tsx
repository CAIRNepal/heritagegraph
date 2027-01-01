"use client";

import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { request, useLoad } from "./api";
import { appendRights, AuthImage, Empty, EMPTY_RIGHTS, Field, fileProblem, Loaded, PageShell, PhotoField, PhotoRights, Section, useSubmit, type Rights } from "./common";
import { RecordPicker } from "./record-picker";

interface InscriptionRow {
  id: string;
  position: string;
  script: string;
  lines: string[];
  reading: string;
  status: "pending" | "approved" | "rejected";
  created_by: string;
  photo_id: string | null;
  alt_text: string;
  credit: string;
}

interface InscriptionList {
  record_name: string;
  can_review: boolean;
  results: InscriptionRow[];
}

export function InscriptionCard({ row, children }: { row: InscriptionRow; children?: React.ReactNode }) {
  const t = useTranslations("contributorSupport.inscription");
  const status = useTranslations("contributorSupport.reviewStatus");
  return (
    <li className="border border-border">
      {row.photo_id ? <AuthImage path={`photos/${row.photo_id}/`} alt={row.alt_text} className="max-h-80 w-full" /> : null}
      <div className="space-y-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">{row.position}</p>
          <span className="border border-border px-2 py-1 text-xs">{status(row.status)}</span>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-primary">{t("stone")}</h3>
          <ol className="mt-1 list-decimal border-l-2 border-primary pl-8">
            {row.lines.map((line, i) => (
              <li key={i} className="whitespace-pre-wrap break-words">
                {line}
              </li>
            ))}
          </ol>
          {row.script ? <p className="text-xs text-muted-foreground">{row.script}</p> : null}
        </div>
        {row.reading ? (
          <div className="bg-muted p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider">{t("readingBy", { name: row.created_by })}</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm">{row.reading}</p>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">{[row.created_by, row.credit].filter(Boolean).join(" · ")}</p>
        {children}
      </div>
    </li>
  );
}

function InscriptionForm({ path, onSent }: { path: string; onSent: () => void }) {
  const t = useTranslations("contributorSupport.inscription");
  const submit = useSubmit();
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState<Rights>(EMPTY_RIGHTS);
  const [position, setPosition] = useState("");
  const [script, setScript] = useState("");
  const [text, setText] = useState("");
  const [reading, setReading] = useState("");
  const [sent, setSent] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSent(false);
    const missing: Record<string, string> = {};
    if (!file) missing.file = t("needPhoto");
    if (!position.trim()) missing.position = t("needPosition");
    if (!text.trim()) missing.lines = t("needLines");
    if (Object.keys(missing).length || !file || fileProblem(file)) {
      submit.setErrors(missing);
      return;
    }
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("position", position);
    form.append("script", script);
    form.append("reading", reading);
    for (const line of text.replace(/\n+$/, "").split("\n")) form.append("lines", line);
    appendRights(form, rights);
    const ok = await submit.run(async (token) => {
      await request(token, path, "POST", form);
    });
    if (!ok) return;
    setFile(null);
    setPosition("");
    setText("");
    setReading("");
    setRights({ ...rights, alt_text: "" });
    setSent(true);
    onSent();
  }

  return (
    <form onSubmit={send} noValidate className="space-y-4">
      <PhotoField file={file} onChange={setFile} error={submit.errors.file} />
      <Field label={t("position")} hint={t("positionHint")} error={submit.errors.position}>
        {(id) => <Input id={id} className="min-h-11" maxLength={300} value={position} onChange={(e) => setPosition(e.target.value)} />}
      </Field>
      <Field label={t("lines")} hint={t("linesHint")} error={submit.errors.lines}>
        {(id) => <Textarea id={id} rows={5} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Field label={t("script")} hint={t("scriptHint")}>
        {(id) => <Input id={id} className="min-h-11" maxLength={100} value={script} onChange={(e) => setScript(e.target.value)} />}
      </Field>
      <div className="border-t border-border pt-4">
        <Field label={t("reading")} hint={t("readingHint")}>
          {(id) => <Textarea id={id} rows={3} value={reading} onChange={(e) => setReading(e.target.value)} />}
        </Field>
      </div>
      <PhotoRights value={rights} onChange={setRights} errors={submit.errors} />
      {submit.feedback}
      {sent ? (
        <p role="status" className="border border-primary bg-primary/10 p-3 text-sm">
          {t("sent")}
        </p>
      ) : null}
      <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={submit.sending}>
        {submit.sending ? t("sending") : t("send")}
      </Button>
    </form>
  );
}

export function RecordInscriptions({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.inscription");
  const path = `records/${entityId}/inscriptions/`;
  const state = useLoad<InscriptionList>(path);
  const review = useSubmit();
  const decide = (id: string, decision: "approved" | "rejected") =>
    void review.run(async (token) => {
      await request(token, `inscriptions/${id}/review/`, "POST", { decision });
      state.reload();
    });

  return (
    <Loaded state={state} onRetry={state.reload}>
      {(data) => (
        <div className="space-y-6">
          <Section icon="manuscript" title={t("onRecord", { name: data.record_name })}>
            {data.results.length === 0 ? (
              <Empty icon="manuscript">{t("none")}</Empty>
            ) : (
              <ul className="space-y-4">
                {data.results.map((row) => (
                  <InscriptionCard key={row.id} row={row}>
                    {data.can_review && row.status === "pending" ? (
                      <div className="flex gap-2">
                        <Button type="button" className="min-h-11" onClick={() => decide(row.id, "approved")}>
                          {t("approve")}
                        </Button>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => decide(row.id, "rejected")}>
                          {t("reject")}
                        </Button>
                      </div>
                    ) : null}
                  </InscriptionCard>
                ))}
              </ul>
            )}
            {review.feedback}
          </Section>
          <Section icon="contribute" title={t("addTitle")} hint={t("addHint")}>
            <InscriptionForm path={path} onSent={state.reload} />
          </Section>
        </div>
      )}
    </Loaded>
  );
}

function Inner() {
  const t = useTranslations("contributorSupport.inscription");
  const router = useRouter();
  const record = useSearchParams().get("record");
  return (
    <PageShell icon="manuscript" title={t("title")} intro={t("intro")}>
      {record ? (
        <>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => router.push("/contribute/inscriptions")}>
            {t("otherRecord")}
          </Button>
          <RecordInscriptions entityId={record} />
        </>
      ) : (
        <Section icon="search" title={t("pick")}>
          <RecordPicker onPick={(id) => router.push(`/contribute/inscriptions?record=${id}`)} />
        </Section>
      )}
    </PageShell>
  );
}

export function InscriptionsWorkspace() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
