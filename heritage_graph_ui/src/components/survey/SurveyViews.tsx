"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, Clock, FileText, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  contactsCsv,
  downloadCsv,
  formatCodeInput,
  toCsv,
  type SavedRow,
  type SurveyDraft,
  type SurveyMeta,
} from "@/lib/survey/survey-engine";
import type { SurveyDefinition, Translate } from "@/lib/survey/types";

const FACT_ICONS = { doc: FileText, clock: Clock, lock: Lock } as const;

export const eyebrowCls = "font-mono text-[0.7rem] uppercase tracking-[0.14em] text-muted-foreground";

// ------------------------------------------------------------------ start

interface SurveyStartViewProps {
  S: SurveyDefinition;
  t: Translate;
  dateLocale?: string;
  draft: SurveyDraft | null;
  savedCount: number;
  closed: { closed: boolean; text: string };
  onStart: () => void;
  onResume: () => void;
  onDiscard: () => void;
  /** Resolve a typed resume code; returns an error message, or null when the draft was opened. */
  onResumeCode: (code: string) => string | null;
}

export function SurveyStartView({
  S,
  t,
  dateLocale,
  draft,
  savedCount,
  closed,
  onStart,
  onResume,
  onDiscard,
  onResumeCode,
}: SurveyStartViewProps) {
  const [code, setCode] = useState("");
  const [codeMsg, setCodeMsg] = useState<string | null>(null);

  const footer = (
    <footer className="flex flex-col gap-2 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-2xl">{t(S.footer)}</p>
      <a href="#data" className="shrink-0 underline underline-offset-4 hover:text-foreground">
        {t("Collected responses on this device ({n})", { n: savedCount })}
      </a>
    </footer>
  );

  if (closed.closed) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-10 py-6">
        <section className="space-y-4">
          <h1 className="font-serif text-4xl font-bold tracking-tight md:text-5xl">{t(S.title)}</h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            {closed.text} {t("Thank you to everyone who took part.")}
          </p>
        </section>
        {footer}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-10 py-6">
      <section className="grid gap-8 md:grid-cols-[1.25fr_1fr] md:items-start">
        <div className="space-y-5">
          <h1 className="font-serif text-4xl leading-[1.05] font-bold tracking-tight md:text-5xl">{t(S.title)}</h1>
          <p className="max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">{t(S.lede)}</p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {draft ? (
              <>
                <Button size="lg" onClick={onResume}>
                  {t("Continue where you left off")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button size="lg" variant="ghost" onClick={onDiscard}>
                  {t("Start a new one")}
                </Button>
              </>
            ) : (
              <Button size="lg" onClick={onStart}>
                {t(S.start)}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
          {closed.text ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CalendarDays className="size-4" aria-hidden="true" />
              {closed.text}
            </p>
          ) : null}
          {draft ? (
            <p className="text-xs text-muted-foreground">
              {t("Unfinished response {code}, started {d}.", {
                code: draft.meta.resume_code,
                d: new Date(draft.meta.started_at).toLocaleString(dateLocale),
              })}
            </p>
          ) : null}

          <form
            className="max-w-sm space-y-2 pt-2"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              setCodeMsg(onResumeCode(code.trim()));
            }}
          >
            <label htmlFor="survey-resume-code" className="text-sm font-medium text-foreground">
              {t("Have a resume code?")}
            </label>
            <div className="flex gap-2">
              <Input
                id="survey-resume-code"
                value={code}
                maxLength={9}
                spellCheck={false}
                autoCapitalize="characters"
                placeholder={t("e.g. {code}", { code: "K7M2-QX9P" })}
                onChange={(e) => setCode(formatCodeInput(e.target.value))}
                className="font-mono"
              />
              <Button type="submit" variant="outline">
                {t("Resume")}
              </Button>
            </div>
            {codeMsg ? <p className="text-xs text-destructive">{codeMsg}</p> : null}
          </form>
        </div>

        <Card className="gap-4">
          <CardHeader>
            <CardTitle className="font-serif text-lg">{t("What we will ask")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {S.outline.map((s, i) => (
                <li key={s.title} className="flex items-baseline gap-3 text-sm">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs text-primary">
                    {i + 1}
                  </span>
                  <span className="flex-1 text-foreground">{t(s.title)}</span>
                  {s.when ? <em className="text-xs text-muted-foreground not-italic">{t("if it applies")}</em> : null}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {S.facts.map(([ic, h, p]) => {
          const Icon = FACT_ICONS[ic];
          return (
            <div key={h} className="flex gap-3 rounded-xl border border-border bg-card p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4.5" aria-hidden="true" />
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">{t(h)}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{t(p)}</p>
              </div>
            </div>
          );
        })}
      </section>

      {footer}
    </div>
  );
}

// ------------------------------------------------------------------ done

interface SurveyDoneViewProps {
  S: SurveyDefinition;
  t: Translate;
  last: SurveyMeta;
  row: SavedRow | undefined;
  onAgain: () => void;
}

export function SurveyDoneView({ S, t, last, row, onAgain }: SurveyDoneViewProps) {
  return (
    <div className="mx-auto w-full max-w-2xl py-10">
      <Card className="items-center gap-4 px-6 py-10 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <CheckCircle2 className="size-7" aria-hidden="true" />
        </span>
        <h1 className="font-serif text-2xl font-bold tracking-tight md:text-3xl">{t(S.thanks)}</h1>
        <p className="max-w-lg text-muted-foreground">{t(S.closing)}</p>
        <p className="text-muted-foreground">{t("Saved on this device.")}</p>
        <p className="font-mono text-xs text-muted-foreground">{t("Reference {id}", { id: last.response_id })}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Button onClick={onAgain}>{t("Start a new response")}</Button>
          {row ? (
            <Button variant="outline" onClick={() => downloadCsv(`${last.response_id}.csv`, toCsv(S, [row]))}>
              {t("Download my answers (CSV)")}
            </Button>
          ) : null}
          <Button variant="ghost" asChild>
            <a href="#data">{t("Collected responses")}</a>
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ collected responses

interface SurveyResponsesViewProps {
  S: SurveyDefinition;
  t: Translate;
  dateLocale?: string;
  rows: SavedRow[];
  onWipe: () => void;
}

export function SurveyResponsesView({ S, t, dateLocale, rows, onWipe }: SurveyResponsesViewProps) {
  const [wipeOpen, setWipeOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const done = rows.filter((r) => r.data.status === "complete").length;
  const stamp = new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 py-6">
      <div className="space-y-2">
        <h1 className="font-serif text-3xl font-bold tracking-tight">{t("Collected responses")}</h1>
        <p className="max-w-2xl text-muted-foreground">
          {t("Responses saved in this browser. Export them to CSV regularly; clearing the browser deletes them.")}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {[
          [rows.length, t("saved on this device")],
          [done, t("complete")],
        ].map(([n, l]) => (
          <div key={String(l)} className="rounded-xl border border-border bg-card p-4">
            <p className="font-serif text-3xl font-bold text-foreground">{n}</p>
            <p className="text-sm text-muted-foreground">{l}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!rows.length}
          onClick={() => downloadCsv(`${S.csv.replace(/\.csv$/, "")}_${stamp}.csv`, toCsv(S, rows))}
        >
          {t("Export answers CSV")}
        </Button>
        <Button
          variant="outline"
          disabled={!rows.some((r) => r.contact)}
          title={t("Phone and email for verification only, kept apart from the answers")}
          onClick={() => downloadCsv(`${S.id}_contacts_${stamp}.csv`, contactsCsv(rows))}
        >
          {t("Export contacts CSV")}
        </Button>
        <span className="flex-1" />
        <Button
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={!rows.length}
          onClick={() => {
            setConfirmText("");
            setWipeOpen(true);
          }}
        >
          {t("Delete from this device")}
        </Button>
      </div>

      {rows.length ? (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Reference")}</TableHead>
                  <TableHead>{t("Submitted")}</TableHead>
                  <TableHead>{t(S.listCol[0])}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows
                  .slice()
                  .reverse()
                  .slice(0, 50)
                  .map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.id}</TableCell>
                      <TableCell>{new Date(r.at).toLocaleString(dateLocale)}</TableCell>
                      {/* shown translated; the stored and exported values stay in English */}
                      <TableCell>{t(r.data.contribution_type_label || r.data[S.listCol[1]] || "") || "–"}</TableCell>
                      <TableCell>{t(r.data.status ?? "")}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
            {rows.length > 50 ? (
              <p className="px-2 pt-2 text-xs text-muted-foreground">
                {t("Showing the latest 50 of {n}.", { n: rows.length })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card className="p-6">
          <p className="text-muted-foreground">{t("No responses on this device yet.")}</p>
        </Card>
      )}

      <Button variant="outline" asChild>
        <a href="#">{t("Back to the start")}</a>
      </Button>

      <Dialog open={wipeOpen} onOpenChange={setWipeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Delete from this device")}</DialogTitle>
            <DialogDescription>
              {t("This deletes {n} responses from this browser. Export first. Type DELETE to confirm.", { n: rows.length })}
            </DialogDescription>
          </DialogHeader>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" className="font-mono" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setWipeOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={confirmText !== "DELETE"}
              onClick={() => {
                onWipe();
                setWipeOpen(false);
              }}
            >
              {t("Delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

