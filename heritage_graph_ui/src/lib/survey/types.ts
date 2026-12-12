/**
 * Types for the one-question-per-screen contribution survey (`/survey`).
 *
 * Ported from the standalone GovSim survey engine (`govsim-survey/src/core.js`). The schema shape is kept
 * as-is so the questionnaire can be refreshed from that project without rewriting it.
 */

/** Answers keyed by item id. Values are strings, numbers or string arrays (multi-choice). */
export type Answers = Record<string, unknown>;

/** Translate a display string (English key), optionally filling `{name}` placeholders. */
export type Translate = (s: string, vars?: Record<string, string | number>) => string;

/** A value that may be computed from the answers so far. */
export type Dyn<V> = V | ((a: Answers, t: Translate) => V);

/** An option: `[storedValue, label]`, or a plain string used as both. */
export type SurveyOption = string | readonly [string, string];

export type SurveyItemType =
  | "note"
  | "single"
  | "multi"
  | "text"
  | "long"
  | "number"
  | "email"
  | "tel"
  | "combo";

export interface SurveyItem {
  id?: string;
  /** CSV column name. */
  col?: string;
  type: SurveyItemType;
  label?: Dyn<string>;
  hint?: Dyn<string>;
  /** Placeholder. */
  ph?: string;
  /** `"hard"` blocks moving on; `true` warns once and lets the person skip. */
  req?: "hard" | boolean;
  opts?: readonly SurveyOption[] | ((a: Answers) => readonly SurveyOption[]);
  when?: (a: Answers) => boolean;
  min?: number;
  max?: number;
  /** Neighbouring items with the same `pack` share one screen. */
  pack?: string;
  /** Static HTML for `note` items (trusted, from the schema). */
  html?: string;
  /** Options for `combo`: `[value, description]`. */
  list?: readonly (readonly [string, string])[];
  /** Contact details: kept out of the answers CSV, exported separately. */
  contact?: boolean;
  /** Multi-choice values that clear every other choice. */
  exclusive?: readonly string[];
}

export interface SurveySection {
  id: string;
  title: string;
  intro?: string;
  when?: (a: Answers) => boolean;
  items: SurveyItem[];
}

export interface SurveyConfig {
  accepting: boolean;
  /** ISO 8601 date-time after which responses stop, or null. */
  closes: string | null;
}

export interface SurveyDefinition {
  id: string;
  prefix: string;
  csv: string;
  version: string;
  short: string;
  audience: string;
  title: string;
  lede: string;
  facts: readonly (readonly ["doc" | "clock" | "lock", string, string])[];
  footer: string;
  thanks: string;
  closing: string;
  start: string;
  modes: readonly string[];
  defaultReq: boolean;
  skipNote: string;
  listCol: readonly [string, string];
  contactFields: { phone: string; email: string };
  outline: readonly { title: string; when?: boolean }[];
  sections: SurveySection[];
  derived: readonly (readonly [string, (a: Answers) => string])[];
  config: SurveyConfig;
}
