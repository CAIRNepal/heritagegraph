"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/contribution-stage";

import { request, useLoad } from "./api";
import { appendRights, AuthImage, Empty, EMPTY_RIGHTS, Field, fileProblem, Loaded, PageShell, PhotoField, PhotoRights, Section, useSubmit, type Rights } from "./common";

interface Observance {
  kind: "festival" | "ritual";
  id: number;
  name: string;
}

interface Sighting {
  id: string;
  observed_on: string;
  place_text: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  observer: string;
  photo_id: string | null;
  alt_text: string;
  record_name?: string;
}

interface SightingList {
  results: Sighting[];
  can_review: boolean;
}

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function SightingRow({ row, children }: { row: Sighting; children?: React.ReactNode }) {
  const t = useTranslations("contributorSupport.sighting");
  const status = useTranslations("contributorSupport.reviewStatus");
  const locale = useLocale();
  const day = formatDay(locale, `${row.observed_on}T00:00:00`);
  return (
    <li className="border border-border">
      <div className="flex gap-3 p-3">
        {row.photo_id ? <AuthImage path={`photos/${row.photo_id}/`} alt={row.alt_text} className="size-20 shrink-0 object-cover" /> : <span className="flex size-20 shrink-0 items-center justify-center bg-muted"><HgIcon name="festival" size={24} /></span>}
        <div className="min-w-0 space-y-1">
          {row.record_name ? <p className="font-medium">{row.record_name}</p> : null}
          <p className="text-sm">{t("seenOn", { name: row.observer, day })}</p>
          <p className="break-words text-sm">{row.note}</p>
          <p className="text-xs text-muted-foreground">{[row.place_text, status(row.status)].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {children ? <div className="border-t border-border p-3">{children}</div> : null}
    </li>
  );
}

/** Approved sightings of one festival or ritual, with what they do not show. */
export function SightingsForRecord({ kind, id }: { kind: Observance["kind"]; id: number }) {
  const t = useTranslations("contributorSupport.sighting");
  const state = useLoad<SightingList>(`sightings/?kind=${kind}&id=${id}`, { anonymous: true });
  return (
    <Section icon="festival" title={t("seen")} hint={t("onlyOneDay")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) =>
          data.results.length === 0 ? (
            <Empty icon="festival">{t("noneForRecord")}</Empty>
          ) : (
            <ul className="space-y-3">
              {data.results.map((row) => (
                <SightingRow key={row.id} row={row} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </Section>
  );
}

function SightingForm({ onSent }: { onSent: () => void }) {
  const t = useTranslations("contributorSupport.sighting");
  const submit = useSubmit();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Observance | null>(null);
  const [day, setDay] = useState(today);
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState<Rights>(EMPTY_RIGHTS);
  const [sent, setSent] = useState(false);
  const list = useLoad<{ results: Observance[] }>(`observances/?q=${encodeURIComponent(q.trim())}`);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSent(false);
    const missing: Record<string, string> = {};
    if (!picked) missing.kind = t("needRecord");
    if (!day) missing.observed_on = t("needDay");
    if (!note.trim()) missing.note = t("needNote");
    if (Object.keys(missing).length || !picked || (file && fileProblem(file))) {
      submit.setErrors(missing);
      return;
    }
    const form = new FormData();
    form.append("kind", picked.kind);
    form.append("id", String(picked.id));
    form.append("observed_on", day);
    form.append("place_text", place.trim());
    form.append("note", note.trim());
    if (file) {
      form.append("file", file, file.name);
      appendRights(form, rights);
    }
    const ok = await submit.run(async (token) => {
      await request(token, "sightings/", "POST", form);
    });
    if (!ok) return;
    setNote("");
    setFile(null);
    setPicked(null);
    setSent(true);
    onSent();
  }

  return (
    <form onSubmit={send} noValidate className="space-y-4">
      {picked ? (
        <div className="flex items-center justify-between gap-3 border border-primary bg-primary/10 p-3">
          <p className="min-w-0 break-words text-sm font-medium">{picked.name}</p>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPicked(null)}>
            {t("change")}
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Field label={t("which")} error={submit.errors.kind}>
            {(id) => <Input id={id} type="search" className="min-h-11" value={q} onChange={(e) => setQ(e.target.value)} />}
          </Field>
          <Loaded state={list} onRetry={list.reload}>
            {(data) =>
              data.results.length === 0 ? (
                <Empty icon="festival">{t("noMatch")}</Empty>
              ) : (
                <ul className="max-h-64 divide-y divide-border overflow-y-auto border border-border">
                  {data.results.map((o) => (
                    <li key={`${o.kind}-${o.id}`}>
                      <button type="button" className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm hover:bg-muted" onClick={() => setPicked(o)}>
                        <HgIcon name={o.kind === "festival" ? "festival" : "ritual"} size={18} className="shrink-0 text-primary" />
                        {o.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("day")} error={submit.errors.observed_on}>
          {(id) => <Input id={id} type="date" max={today()} className="min-h-11" value={day} onChange={(e) => setDay(e.target.value)} />}
        </Field>
        <Field label={t("place")}>{(id) => <Input id={id} className="min-h-11" maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} />}</Field>
      </div>
      <Field label={t("what")} error={submit.errors.note}>
        {(id) => <Textarea id={id} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <PhotoField file={file} onChange={setFile} />
      {file ? <PhotoRights value={rights} onChange={setRights} errors={submit.errors} /> : null}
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

function ReviewQueue() {
  const t = useTranslations("contributorSupport.sighting");
  const state = useLoad<SightingList>("sightings/?pending=1");
  const submit = useSubmit();
  const decide = (id: string, decision: "approved" | "rejected") =>
    void submit.run(async (token) => {
      await request(token, `sightings/${id}/review/`, "POST", { decision });
      state.reload();
    });
  return (
    <Section icon="search" title={t("queue")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) =>
          data.results.length === 0 ? (
            <Empty icon="festival">{t("queueEmpty")}</Empty>
          ) : (
            <ul className="space-y-3">
              {data.results.map((row) => (
                <SightingRow key={row.id} row={row}>
                  <div className="flex gap-2">
                    <Button type="button" className="min-h-11" onClick={() => decide(row.id, "approved")}>
                      {t("approve")}
                    </Button>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => decide(row.id, "rejected")}>
                      {t("reject")}
                    </Button>
                  </div>
                </SightingRow>
              ))}
            </ul>
          )
        }
      </Loaded>
      {submit.feedback}
    </Section>
  );
}

export function Sightings() {
  const t = useTranslations("contributorSupport.sighting");
  const mine = useLoad<SightingList>("sightings/?mine=1");
  return (
    <PageShell icon="festival" title={t("title")} intro={t("intro")}>
      <p className="border-l-2 border-primary pl-3 text-sm">{t("onlyOneDay")}</p>
      <Section icon="contribute" title={t("new")}>
        <SightingForm onSent={mine.reload} />
      </Section>
      <Section icon="history" title={t("mine")}>
        <Loaded state={mine} onRetry={mine.reload}>
          {(data) =>
            data.results.length === 0 ? (
              <Empty icon="festival">{t("none")}</Empty>
            ) : (
              <ul className="space-y-3">
                {data.results.map((row) => (
                  <SightingRow key={row.id} row={row} />
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      {mine.data?.can_review ? <ReviewQueue /> : null}
    </PageShell>
  );
}
