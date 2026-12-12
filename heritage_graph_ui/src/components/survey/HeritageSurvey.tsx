"use client";

/**
 * The HeritageGraph contribution survey: the contribute questions, one question per screen.
 *
 * Ported from the standalone survey (`govsim-survey`, `citizen.html`) and restyled with the project theme.
 * Everything stays in this browser: drafts are saved as you go and can be resumed with a code, and submitted
 * responses are kept on this device and exported to CSV from "Collected responses" (`#data`).
 * Views: start (no hash), the form (`#form`) and collected responses (`#data`).
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, ChevronDown, ChevronUp, Lock } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { HERITAGE_SURVEY } from "@/lib/survey/heritage-survey-schema";
import {
  answered,
  buildScreens,
  closedInfo,
  CODE_RE,
  contactRow,
  createStore,
  empty,
  invalid,
  isQuestion,
  isRequired,
  keyOf,
  makeTranslate,
  newCode,
  newId,
  responseRow,
  screenIndex,
  visibleSections,
  type SavedRow,
  type SurveyDraft,
  type SurveyMeta,
} from "@/lib/survey/survey-engine";
import type { Answers } from "@/lib/survey/types";
import { SurveyItemField, SurveyNote } from "./SurveyItemField";
import { eyebrowCls, SurveyDoneView, SurveyResponsesView, SurveyStartView } from "./SurveyViews";

const S = HERITAGE_SURVEY;
type View = "start" | "form" | "data";

interface Model {
  A: Answers;
  meta: SurveyMeta | null;
  cur: string | null;
  pos: number;
  dir: 1 | -1;
  /** Screen whose "not answered yet" warning has been shown (pressing OK again skips). */
  warned: string | null;
}

const FIELD_SELECTOR = "input[type=text],input[type=number],input[type=tel],input[type=email],textarea";

/**
 * Focus the first text box when a screen mounts (mouse and keyboard users only), so people can type straight
 * away. It runs on mount rather than on screen change because the next screen mounts only after the previous
 * one has finished its exit animation.
 */
function FocusFirstField({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(pointer:fine)").matches) return;
    ref.current?.querySelector<HTMLElement>(FIELD_SELECTOR)?.focus({ preventScroll: true });
  }, []);
  return <div ref={ref}>{children}</div>;
}

const viewFromHash = (): View => {
  const h = window.location.hash.slice(1);
  return h === "form" ? "form" : h === "data" ? "data" : "start";
};

export function HeritageSurvey() {
  const locale = useLocale();
  const [ne, setNe] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (locale !== "ne") return;
    let alive = true;
    void import("@/lib/survey/heritage-survey-ne.json").then((m) => {
      if (alive) setNe(m.default as Record<string, string>);
    });
    return () => {
      alive = false;
    };
  }, [locale]);
  const t = useMemo(() => makeTranslate(locale === "ne" ? ne : null), [locale, ne]);
  const dateLocale = locale === "ne" ? "ne-NP" : undefined;

  const store = useMemo(() => createStore(S), []);
  const model = useRef<Model>({ A: {}, meta: null, cur: null, pos: 0, dir: 1, warned: null });
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  // null until mounted: the view depends on the address and on this browser's storage
  const [view, setView] = useState<View | null>(null);
  const [done, setDone] = useState<SurveyMeta | null>(null);
  const [rows, setRows] = useState<SavedRow[]>([]);
  const [message, setMessage] = useState<{ text: string; kind: "err" | "info" } | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [laterOpen, setLaterOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const shake = useAnimationControls();
  const reduceMotion = useReducedMotion();

  // ---------------------------------------------------------------- routing
  useEffect(() => {
    const sync = () => {
      setDone(null);
      setRows(store.rows());
      setView(viewFromHash());
      window.scrollTo(0, 0);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [store]);

  /** Navigate, rendering even when the address does not change. */
  const go = useCallback(
    (h: "" | View) => {
      if (window.location.hash.slice(1) === h) {
        setDone(null);
        setRows(store.rows());
        setView(h === "" ? "start" : h);
        window.scrollTo(0, 0);
      } else window.location.hash = h;
    },
    [store],
  );

  const saveDraft = useCallback(() => {
    const m = model.current;
    if (m.meta) store.saveDraft({ A: m.A, meta: m.meta, cur: m.cur, pos: m.pos });
  }, [store]);

  const load = (d: SurveyDraft) => {
    model.current = {
      A: d.A ?? {},
      meta: { ...d.meta, resume_code: d.meta.resume_code || newCode() },
      cur: d.cur ?? null,
      pos: d.pos ?? 0,
      dir: 1,
      warned: null,
    };
  };

  const closed = closedInfo(S, t, dateLocale);

  // Opening #form directly (reload, back button): pick up the draft open on this device, or go to the start.
  useEffect(() => {
    if (view !== "form") return;
    if (closedInfo(S, t).closed) return go("");
    if (!model.current.meta) {
      const d = store.draft();
      if (!d) return go("");
      load(d);
      rerender();
    }
  }, [view, store, go, t]);

  const begin = () => {
    model.current = {
      A: {},
      meta: {
        response_id: newId(S),
        resume_code: newCode(),
        started_at: new Date().toISOString(),
        mode: S.modes[0] ?? "",
        v: S.version,
      },
      cur: null,
      pos: 0,
      dir: 1,
      warned: null,
    };
    setMessage(null);
    setMissing(new Set());
    saveDraft();
    go("form");
  };

  // ---------------------------------------------------------------- moving between screens
  const move = useCallback(
    (d: 1 | -1) => {
      const m = model.current;
      const list = buildScreens(S, m.A);
      const i = Math.max(0, Math.min(list.length - 1, screenIndex(list, m.cur, m.pos) + d));
      m.cur = list[i].key;
      m.pos = i;
      m.dir = d;
      m.warned = null;
      setMessage(null);
      setMissing(new Set());
      saveDraft();
      rerender();
      window.scrollTo(0, 0);
    },
    [saveDraft],
  );

  const submit = useCallback(() => {
    const m = model.current;
    if (!m.meta) return;
    if (closedInfo(S, t).closed) {
      setMessage({ text: t("This survey has closed, so the response cannot be submitted."), kind: "err" });
      return;
    }
    const meta: SurveyMeta = { ...m.meta, status: "complete", submitted_at: new Date().toISOString(), lang: locale === "ne" ? "ne" : "en" };
    const contact = contactRow(S, m.A, meta);
    const all = store.rows();
    all.push({
      id: meta.response_id,
      at: meta.submitted_at!,
      data: responseRow(S, m.A, meta),
      contact: contact.phone || contact.email ? contact : null,
    });
    store.saveRows(all);
    store.clearDraft(meta.resume_code);
    model.current = { A: {}, meta: null, cur: null, pos: 0, dir: 1, warned: null };
    setRows(all);
    setDone(meta);
    // leave #form so a reload shows the start page, not an empty form
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    window.scrollTo(0, 0);
  }, [locale, store, t]);

  const next = useCallback(() => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    const m = model.current;
    const list = buildScreens(S, m.A);
    const s = list[screenIndex(list, m.cur, m.pos)];
    if (s.review) return submit();
    if (isQuestion(s) && s.its) {
      const fail = (keys: string[], text: string) => {
        setMissing(new Set(keys));
        setMessage({ text, kind: "err" });
        if (!reduceMotion) void shake.start({ x: [0, -8, 8, -5, 5, 0], transition: { duration: 0.35 } });
      };
      const hard = s.its.filter((it) => it.req === "hard" && !answered(it, m.A));
      if (hard.length) return fail(hard.map(keyOf), t("Please answer this to continue."));
      const bad = s.its.filter((it) => !empty(m.A[keyOf(it)]) && invalid(it, m.A, t));
      if (bad.length) return fail(bad.map(keyOf), invalid(bad[0], m.A, t));
      const soft = s.its.filter((it) => it.req !== "hard" && isRequired(S, it) && !answered(it, m.A));
      if (soft.length && m.warned !== s.key) {
        m.warned = s.key;
        setMissing(new Set(soft.map(keyOf)));
        setMessage({ text: t("Not answered yet. {note} Press OK again to skip.", { note: t(S.skipNote) }), kind: "info" });
        return;
      }
    }
    move(1);
  }, [move, submit, t, shake, reduceMotion]);

  const nextRef = useRef(next);
  nextRef.current = next;

  const onChange = useCallback(
    (id: string, value: unknown, picked?: boolean) => {
      const m = model.current;
      m.A = { ...m.A, [id]: value };
      saveDraft();
      setMissing((prev) => {
        if (!prev.has(id) || empty(value)) return prev;
        const n = new Set(prev);
        n.delete(id);
        return n;
      });
      rerender();
      if (!picked) return;
      // Everything on this screen answered by clicking: move on by itself, as in a conversation.
      const list = buildScreens(S, m.A);
      const s = list[screenIndex(list, m.cur, m.pos)];
      const settled = (it: NonNullable<typeof s.its>[number]) =>
        it.type === "single" ? answered(it, m.A) : it.type === "multi" && it.max ? ((m.A[keyOf(it)] as string[]) ?? []).length >= it.max : false;
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
      if (isQuestion(s) && s.its!.every(settled)) advanceTimer.current = setTimeout(() => nextRef.current(), 420);
    },
    [saveDraft],
  );

  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
  }, []);

  // Keyboard: letters pick an option, Enter moves on.
  useEffect(() => {
    if (view !== "form" || done) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || laterOpen) return;
      const el = e.target as HTMLElement;
      const typing =
        /^(TEXTAREA|SELECT)$/.test(el.tagName) ||
        (el.tagName === "INPUT" && !/radio|checkbox/.test((el as HTMLInputElement).type));
      if (e.key === "Enter" && !/^(TEXTAREA|BUTTON|A)$/.test(el.tagName)) {
        e.preventDefault();
        nextRef.current();
        return;
      }
      if (!typing && /^[a-z]$/i.test(e.key)) {
        const group = formRef.current?.querySelector("[data-survey-choices]");
        const inputs = group ? [...group.querySelectorAll<HTMLInputElement>("input")] : [];
        const inp = inputs[e.key.toUpperCase().charCodeAt(0) - 65];
        if (inp && !inp.disabled) {
          e.preventDefault();
          inp.click();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view, done, laterOpen]);

  const m = model.current;
  const list = view === "form" && m.meta ? buildScreens(S, m.A) : [];
  const idx = list.length ? screenIndex(list, m.cur, m.pos) : 0;
  const screen = list[idx];

  // ---------------------------------------------------------------- render
  if (view === null) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>;
  }

  // The section name is shown on each screen, so the bar carries only the survey name and the save state.
  const topBar = (pct?: number) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={cn(eyebrowCls, "min-w-0 flex-1 truncate")}>{t(S.short)}</p>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs text-muted-foreground">
          <i className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          {t("Saving on this device")}
        </span>
      </div>
      {pct != null ? <Progress value={pct} className="h-1" aria-label={t("{pct}% done", { pct })} /> : null}
    </div>
  );

  if (done) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        {topBar(100)}
        <SurveyDoneView S={S} t={t} last={done} row={rows.find((r) => r.id === done.response_id)} onAgain={begin} />
      </div>
    );
  }

  if (view === "data") {
    return (
      <div className="mx-auto w-full max-w-5xl">
        {topBar()}
        <SurveyResponsesView
          S={S}
          t={t}
          dateLocale={dateLocale}
          rows={rows}
          onWipe={() => {
            store.saveRows([]);
            setRows([]);
          }}
        />
      </div>
    );
  }

  if (view === "start" || !screen || !m.meta) {
    const draft = store.draft();
    return (
      <div className="mx-auto w-full max-w-5xl">
        {topBar()}
        <SurveyStartView
          S={S}
          t={t}
          dateLocale={dateLocale}
          draft={draft}
          savedCount={rows.length}
          closed={closed}
          onStart={begin}
          onResume={() => {
            if (!draft) return;
            load(draft);
            go("form");
          }}
          onDiscard={() => {
            store.detachDraft();
            begin();
          }}
          onResumeCode={(code) => {
            if (!CODE_RE.test(code)) return t("Codes look like {code}.", { code: "K7M2-QX9P" });
            const d = store.findDraft(code);
            if (d && !store.sameVersion(d))
              return t(
                "This code belongs to an earlier version of the questionnaire and cannot be resumed. Please start a new response.",
              );
            if (!d) return t("No unfinished response with that code.");
            load(d);
            saveDraft();
            go("form");
            return null;
          }}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------- one question per screen
  const secs = visibleSections(S, m.A);
  const total = list.filter(isQuestion).length;
  const qn = list.slice(0, idx + 1).filter(isQuestion).length;
  const pct = Math.round((100 * idx) / Math.max(1, list.length - 1));
  m.cur = screen.key;
  m.pos = idx;

  let body: React.ReactNode;
  let ok = "OK";
  if (screen.intro && screen.sec) {
    body = (
      <div className="space-y-5">
        <p className={eyebrowCls}>{t("Part {i} of {n}", { i: secs.indexOf(screen.sec) + 1, n: secs.length })}</p>
        <h1 className="font-serif text-3xl leading-tight font-bold tracking-tight md:text-4xl">{t(screen.sec.title)}</h1>
        {screen.sec.intro ? <p className="text-lg leading-relaxed text-muted-foreground">{t(screen.sec.intro)}</p> : null}
        {screen.lead?.map((it, i) => <SurveyNote key={i} item={it} t={t} />)}
        {idx === 0 ? (
          <div className="flex gap-3 rounded-xl border border-border bg-card p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Lock className="size-4" aria-hidden="true" />
            </span>
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold text-foreground">
                {t("Your resume code:")} <span className="font-mono">{m.meta.resume_code}</span>
              </p>
              <p className="text-muted-foreground">
                {t("Note it down. You can stop at any time and continue later with this code.")}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    );
    ok = idx === 0 ? "Start" : "Continue";
  } else if (screen.review) {
    const answeredCount = list.filter(isQuestion).filter((x) => x.its!.every((it) => answered(it, m.A))).length;
    body = (
      <div className="space-y-5">
        <p className={eyebrowCls}>{t("Last step")}</p>
        <h1 className="font-serif text-3xl leading-tight font-bold tracking-tight md:text-4xl">{t("Ready to submit?")}</h1>
        <p className="text-lg leading-relaxed text-muted-foreground">
          {t("You answered {done} of {total} questions. Use the arrows to go back and change anything before you submit.", {
            done: answeredCount,
            total,
          })}
        </p>
      </div>
    );
    ok = "Submit";
  } else if (!isQuestion(screen)) {
    body = <SurveyNote item={screen.its![0]} t={t} />;
    ok = "Continue";
  } else {
    body = (
      <div className="space-y-6">
        <p className={eyebrowCls}>{t(screen.sec!.title)}</p>
        <div className="flex items-start gap-3 md:gap-4">
          <span className="flex shrink-0 items-center gap-0.5 pt-2 font-mono text-sm text-primary">
            {qn}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-8">
            {screen.its!.map((it) => (
              <SurveyItemField
                key={keyOf(it)}
                item={it}
                answers={m.A}
                t={t}
                missing={missing.has(keyOf(it))}
                onChange={onChange}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
      {topBar(pct)}

      <div ref={formRef} className="mx-auto w-full max-w-2xl flex-1 py-10 md:py-14">
        <motion.div animate={shake}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={screen.key}
              initial={reduceMotion ? false : { opacity: 0, y: m.dir > 0 ? 24 : -24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: m.dir > 0 ? -16 : 16 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              <FocusFirstField>{body}</FocusFirstField>
            </motion.div>
          </AnimatePresence>

          <div className="mt-8 flex items-center gap-3">
            <Button size="lg" onClick={next} className="min-w-24">
              {t(ok)}
              {ok === "OK" ? <Check className="size-4" aria-hidden="true" /> : null}
            </Button>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {t("press")} <b className="font-semibold text-foreground">Enter ↵</b>
            </span>
          </div>

          {message ? (
            <Alert variant={message.kind === "err" ? "destructive" : "default"} className="mt-4" role="alert">
              <AlertDescription>{message.text}</AlertDescription>
            </Alert>
          ) : null}
        </motion.div>
      </div>

      <nav className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background/95 px-4 py-2.5 backdrop-blur md:-mx-6 md:px-6">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setCopied(false);
              setLaterOpen(true);
            }}
            className="truncate rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("Continue later")} · <span className="font-mono">{m.meta.resume_code}</span>
          </button>
          <span className="flex-1" />
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {t("{pct}% done", { pct })}
            {isQuestion(screen) ? ` · ${t("question {q} of {n}", { q: qn, n: total })}` : ""}
          </span>
          <span className="flex gap-1">
            <Button variant="outline" size="icon" className="size-8" disabled={idx === 0} onClick={() => move(-1)} aria-label={t("Previous")}>
              <ChevronUp className="size-4" aria-hidden="true" />
            </Button>
            <Button variant="outline" size="icon" className="size-8" onClick={next} aria-label={t("Next")}>
              <ChevronDown className="size-4" aria-hidden="true" />
            </Button>
          </span>
        </div>
      </nav>

      <Dialog open={laterOpen} onOpenChange={setLaterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-serif">{t("Continue later")}</DialogTitle>
            <DialogDescription>
              {t("Your answers so far are saved. To continue, open this survey again and enter this code (on this device):")}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-lg border border-border bg-muted/40 py-4 text-center font-mono text-2xl tracking-[0.2em] text-foreground">
            {m.meta.resume_code}
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(m.meta!.resume_code);
                setCopied(true);
              }}
            >
              {copied ? t("Copied") : t("Copy code")}
            </Button>
            <Button onClick={() => setLaterOpen(false)}>{t("OK")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
