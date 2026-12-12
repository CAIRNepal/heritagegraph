/**
 * Survey engine logic, ported from `govsim-survey/src/core.js` without the DOM.
 *
 * Answers are saved in this browser as you go (localStorage); submitted responses stay on this device and are
 * exported to CSV. The CSV columns match the standalone form, so files from both can be combined.
 */

import type {
  Answers,
  SurveyDefinition,
  SurveyItem,
  SurveyOption,
  SurveySection,
  Translate,
} from "./types";

// ------------------------------------------------------------------ model

export interface SurveyMeta {
  response_id: string;
  resume_code: string;
  started_at: string;
  submitted_at?: string;
  mode: string;
  status?: string;
  lang?: string;
  /** Questionnaire version the draft was started with. */
  v: string;
}

export interface SurveyDraft {
  A: Answers;
  meta: SurveyMeta;
  cur: string | null;
  pos: number;
}

export interface SavedRow {
  id: string;
  at: string;
  data: Record<string, string>;
  contact: ContactRow | null;
}

export interface ContactRow {
  response_id: string;
  phone: string;
  email: string;
  submitted_at: string;
}

export interface Screen {
  key: string;
  sec?: SurveySection;
  intro?: boolean;
  review?: boolean;
  /** Notes shown on a section's welcome screen. */
  lead?: SurveyItem[];
  its?: SurveyItem[];
  pack?: string;
}

// ------------------------------------------------------------------ helpers

export const opt = (o: SurveyOption) => (Array.isArray(o) ? { v: o[0], l: o[1] } : { v: o as string, l: o as string });

/** Blank answers: nothing, whitespace only, or an empty multi-choice. Inputs keep the raw text while typing. */
export const empty = (v: unknown) =>
  v == null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

export const keyOf = (it: SurveyItem) => it.id ?? "";

export const val = <V>(x: V | ((a: Answers, t: Translate) => V) | undefined, A: Answers, t: Translate) =>
  typeof x === "function" ? (x as (a: Answers, t: Translate) => V)(A, t) : x;

export const optionsOf = (it: SurveyItem, A: Answers) =>
  (typeof it.opts === "function" ? it.opts(A) : it.opts ?? []).map(opt);

const secVisible = (sec: SurveySection, A: Answers) => !sec.when || sec.when(A);
export const itemVisible = (sec: SurveySection, it: SurveyItem, A: Answers) =>
  secVisible(sec, A) && (!it.when || it.when(A));
export const visibleSections = (S: SurveyDefinition, A: Answers) => S.sections.filter((s) => secVisible(s, A));

export const isRequired = (S: SurveyDefinition, it: SurveyItem) => Boolean(it.req ?? S.defaultReq) && it.type !== "note";

export const answered = (it: SurveyItem, A: Answers) => !empty(A[keyOf(it)]);

export const isQuestion = (s: Screen) => Boolean(s.its && s.its[0].type !== "note");

/**
 * The screens for the answers so far: a welcome screen per section, then one screen per question.
 * Neighbouring items with the same `pack` share a screen.
 */
export function buildScreens(S: SurveyDefinition, A: Answers): Screen[] {
  const out: Screen[] = [];
  for (const sec of visibleSections(S, A)) {
    const lead: SurveyItem[] = [];
    const items: Screen[] = [];
    for (const it of sec.items) {
      if (!itemVisible(sec, it, A)) continue;
      if (!items.length && it.type === "note" && !keyOf(it)) {
        lead.push(it);
        continue;
      }
      const last = items[items.length - 1];
      if (it.pack && last && last.pack === it.pack) {
        last.its!.push(it);
        continue;
      }
      items.push({ key: `${sec.id}:${keyOf(it) || "n" + items.length}`, sec, its: [it], pack: it.pack });
    }
    out.push({ key: `${sec.id}:intro`, sec, intro: true, lead }, ...items);
  }
  out.push({ key: "review", review: true });
  return out;
}

export function screenIndex(list: Screen[], cur: string | null, pos: number) {
  const i = list.findIndex((s) => s.key === cur);
  return i < 0 ? Math.min(pos, list.length - 1) : i;
}

/** Find an item anywhere in the questionnaire by id. */
export function findItem(S: SurveyDefinition, id: string): SurveyItem | null {
  for (const s of S.sections) for (const it of s.items) if (keyOf(it) === id) return it;
  return null;
}

/** A message when a filled-in answer is not acceptable, else "". */
export function invalid(it: SurveyItem, A: Answers, t: Translate): string {
  const v = String(A[keyOf(it)] ?? "").trim();
  if (it.type === "tel" && !/^\+?[0-9][0-9 -]{6,16}$/.test(v))
    return t("That phone number does not look right. Use digits only, e.g. 98XXXXXXXX.");
  if (it.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return t("That email address does not look right.");
  if (it.type === "number") {
    const n = Number(v);
    if (!Number.isFinite(n)) return t("Please enter a number.");
    if (it.min != null && n < it.min) return t("Please enter a number of at least {n}.", { n: it.min });
    if (it.max != null && n > it.max) return t("Please enter a number no greater than {n}.", { n: it.max });
  }
  return "";
}

export function closedInfo(S: SurveyDefinition, t: Translate, locale?: string) {
  const c = S.config;
  const at = c.closes ? new Date(c.closes) : null;
  const fmt = (d: Date) => d.toLocaleString(locale, { dateStyle: "long", timeStyle: "short" });
  if (c.accepting === false || (at && Date.now() > at.getTime()))
    return {
      closed: true,
      text:
        at && Date.now() > at.getTime()
          ? t("This survey closed on {d} and is no longer accepting responses.", { d: fmt(at) })
          : t("This survey is not accepting responses at the moment."),
    };
  return { closed: false, text: at ? t("Open until {d}", { d: fmt(at) }) : "" };
}

// ------------------------------------------------------------------ ids and resume codes

const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
export const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function newCode() {
  const r = crypto.getRandomValues(new Uint32Array(8));
  const s = [...r].map((x) => CODE_ABC[x % CODE_ABC.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export const newId = (S: SurveyDefinition) =>
  `${S.prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

/** Format typed resume codes as `XXXX-XXXX`. */
export function formatCodeInput(raw: string) {
  let v = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (v.length > 4) v = `${v.slice(0, 4)}-${v.slice(4)}`;
  return v;
}

// ------------------------------------------------------------------ storage (this browser only)

export function createStore(S: SurveyDefinition) {
  const KEY_ROWS = `heritagegraph:survey:${S.id}:rows`;
  const KEY_DRAFT = `heritagegraph:survey:${S.id}:draft`;
  const sameVersion = (d: SurveyDraft | null) => (d?.meta?.v ?? "") === S.version;
  const read = <V>(k: string, fallback: V): V => {
    try {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as V) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    sameVersion,
    rows: () => read<SavedRow[]>(KEY_ROWS, []),
    saveRows: (r: SavedRow[]) => localStorage.setItem(KEY_ROWS, JSON.stringify(r)),
    /** The unfinished response open on this device, if it matches this questionnaire version. */
    draft: (): SurveyDraft | null => {
      const code = localStorage.getItem(KEY_DRAFT);
      const d = code ? read<SurveyDraft | null>(`${KEY_DRAFT}:${code}`, null) : null;
      return d && sameVersion(d) ? d : null;
    },
    /** A draft saved on this device under a resume code (any version; the caller checks). */
    findDraft: (code: string) => read<SurveyDraft | null>(`${KEY_DRAFT}:${code}`, null),
    saveDraft: (d: SurveyDraft) => {
      localStorage.setItem(`${KEY_DRAFT}:${d.meta.resume_code}`, JSON.stringify(d));
      localStorage.setItem(KEY_DRAFT, d.meta.resume_code);
    },
    clearDraft: (code: string) => {
      localStorage.removeItem(`${KEY_DRAFT}:${code}`);
      localStorage.removeItem(KEY_DRAFT);
    },
    /** Forget which draft is open, keeping it resumable by code. */
    detachDraft: () => localStorage.removeItem(KEY_DRAFT),
  };
}

export type SurveyStore = ReturnType<typeof createStore>;

// ------------------------------------------------------------------ export

/** One fixed column list in questionnaire order, so every CSV has the same header. */
function columns(S: SurveyDefinition, A: Answers, meta: SurveyMeta): [string, () => string][] {
  const plain = (v: unknown) => (Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v).trim());
  const cols: [string, () => string][] = [
    ["response_id", () => meta.response_id],
    ["survey", () => S.id],
    ["status", () => meta.status ?? ""],
    ["started_at", () => meta.started_at],
    ["submitted_at", () => meta.submitted_at ?? ""],
    [
      "duration_min",
      () =>
        meta.submitted_at
          ? ((new Date(meta.submitted_at).getTime() - new Date(meta.started_at).getTime()) / 60000).toFixed(1)
          : "",
    ],
    ["interviewer_code", () => ""],
    ["mode", () => meta.mode],
    ["language", () => meta.lang ?? ""],
  ];
  for (const sec of S.sections)
    for (const it of sec.items) {
      if (it.contact || it.type === "note") continue; // phone/email go to the separate contacts file
      const label = typeof it.label === "string" ? it.label : keyOf(it);
      cols.push([it.col || label, () => (itemVisible(sec, it, A) ? plain(A[keyOf(it)]) : "")]);
    }
  for (const [name, fn] of S.derived) cols.push([name, () => fn(A)]);
  return cols;
}

export const csvHeader = (S: SurveyDefinition) =>
  columns(S, {}, { response_id: "", resume_code: "", started_at: "", mode: "", v: "" }).map((c) => c[0]);

export function responseRow(S: SurveyDefinition, A: Answers, meta: SurveyMeta) {
  return Object.fromEntries(columns(S, A, meta).map(([k, fn]) => [k, String(fn() ?? "")]));
}

export function contactRow(S: SurveyDefinition, A: Answers, meta: SurveyMeta): ContactRow {
  return {
    response_id: meta.response_id,
    phone: String(A[S.contactFields.phone] ?? ""),
    email: String(A[S.contactFields.email] ?? ""),
    submitted_at: meta.submitted_at ?? "",
  };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(S: SurveyDefinition, rows: SavedRow[]) {
  const head = csvHeader(S);
  const extra = [...new Set(rows.flatMap((r) => Object.keys(r.data)))].filter((k) => !head.includes(k));
  const all = head.concat(extra);
  return (
    "﻿" +
    [all.map(csvCell).join(","), ...rows.map((r) => all.map((k) => csvCell(r.data[k])).join(","))].join("\r\n") +
    "\r\n"
  );
}

const CONTACT_COLS = ["response_id", "phone", "email", "submitted_at"] as const;

export function contactsCsv(rows: SavedRow[]) {
  const cs = rows.map((r) => r.contact).filter((c): c is ContactRow => c != null);
  return (
    "﻿" +
    [CONTACT_COLS.join(","), ...cs.map((c) => CONTACT_COLS.map((k) => csvCell(c[k])).join(","))].join("\r\n") +
    "\r\n"
  );
}

export function downloadCsv(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ------------------------------------------------------------------ language

/**
 * Build the translator. Only what people see is translated; stored answers and CSV columns stay in English,
 * so both languages land in the same columns.
 */
export function makeTranslate(ne: Record<string, string> | null): Translate {
  return (s, vars) => {
    if (s == null || s === "") return s ?? "";
    let r = ne && ne[s] != null ? ne[s] : String(s);
    // in Nepali, numbers inserted into text use Devanagari digits like the text around them
    const digits = (v: string | number) =>
      ne && /^-?[0-9.,]+$/.test(String(v)) ? String(v).replace(/[0-9]/g, (d) => "०१२३४५६७८९"[Number(d)]) : String(v);
    if (vars) r = r.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] == null ? "" : digits(vars[k])));
    return r;
  };
}
