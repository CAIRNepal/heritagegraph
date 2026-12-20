/**
 * Client for /api/v1/stories/ (spec 010). Reads are public. A visitor's key goes
 * in `X-HG-Narrator-Key` for the one call that needs it and is never kept here.
 */

import { apiUrl } from '@/lib/api-client';

const BASE = '/api/v1/stories';
const KEY_HEADER = 'X-HG-Narrator-Key';
const TIMEOUT_MS = 40_000;

export interface Mention {
  ref: string;
  label: string;
  start: number;
  end: number;
}

export interface Segment {
  text: string;
  facts: string[];
  mentions: Mention[];
  tone: string;
}

export interface Chapter {
  order: number;
  title: string;
  beat: string;
  question: string;
  segments: Segment[];
  spoken_text: string;
  narrator: string;
  model: string;
  cost_usd?: number;
}

export interface StoryFact {
  id: string;
  p: string;
  dir?: 'out' | 'in';
  o?: string;
  o_label?: string;
  label?: string;
  value?: string;
  confidence?: string;
  sources?: string[];
}

export interface StorySource {
  id: string;
  title: string;
  removed: boolean;
}

export interface StorySummary {
  slug: string;
  title: string;
  subject_ref: string;
  category: string;
  cover: string;
  lens: string;
  length: string;
  narrator: string;
  narrator_label: string;
  status: string;
  chapter_count: number;
  source_count: number;
  minutes: number;
  play_count: number;
}

export interface Story extends StorySummary {
  parent: string | null;
  via_predicate: string;
  prompt_version: string;
  plan: { lens: string; length: string; beats: { beat: string; title: string; facts: string[] }[]; gaps: { beat: string; missing: string }[] };
  facts: StoryFact[];
  sources: StorySource[];
  chapters: Chapter[];
  stale: boolean;
  created_at: string;
  opening?: string;
  cost_usd?: number;
}

export interface NarratorChoice {
  provider: string;
  model?: string;
  key?: string;
}

/** What the visitor's own spending ceiling looks like to the server (spec 010 D8). */
export interface Spend {
  ceiling_usd: number;
  spent_usd: number;
}

export class StoryApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Extra numbers on a `ceiling` refusal: `estimate_usd` and `remaining_usd`. */
    readonly extra: { estimate_usd?: number; remaining_usd?: number } = {},
  ) {
    super(message);
    this.name = 'StoryApiError';
  }
}

async function call<T>(path: string, init: RequestInit & { key?: string } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body) headers['Content-Type'] = 'application/json';
    if (init.key) headers[KEY_HEADER] = init.key;
    const { key: _key, ...rest } = init;
    void _key;
    const res = await fetch(apiUrl(`${BASE}${path}`), { ...rest, headers, signal: ctl.signal, credentials: 'omit' });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const extra = {
        ...(typeof body.estimate_usd === 'number' ? { estimate_usd: body.estimate_usd } : {}),
        ...(typeof body.remaining_usd === 'number' ? { remaining_usd: body.remaining_usd } : {}),
      };
      throw new StoryApiError(res.status, String(body.code ?? ''), String(body.detail ?? 'That did not work.'), extra);
    }
    return body as T;
  } catch (err) {
    if (err instanceof StoryApiError) throw err;
    throw new StoryApiError(0, 'network', 'The story service could not be reached.');
  } finally {
    clearTimeout(timer);
  }
}

export interface LibraryFilters {
  category?: string;
  length?: string;
  q?: string;
}

export async function fetchLibrary(f: LibraryFilters = {}): Promise<StorySummary[]> {
  const qs = new URLSearchParams();
  if (f.category) qs.set('category', f.category);
  if (f.length) qs.set('length', f.length);
  if (f.q) qs.set('q', f.q);
  const s = qs.toString();
  const body = await call<{ results: StorySummary[] }>(`/${s ? `?${s}` : ''}`);
  return body.results ?? [];
}

export const fetchStory = (slug: string) => call<Story>(`/${encodeURIComponent(slug)}/`);

export interface TellInput {
  subject_ref: string;
  lens?: string;
  length?: string;
  parent?: string;
  via_predicate?: string;
  narrator?: NarratorChoice;
  /** Sent only with a visitor's own key, so the server can stop at the ceiling. */
  spend?: Spend;
}

/** The ceiling travels with a call only when the visitor's own key does. */
function spendBody(narrator?: NarratorChoice, spend?: Spend): Partial<Spend> {
  return narrator?.key && spend ? { ceiling_usd: spend.ceiling_usd, spent_usd: spend.spent_usd } : {};
}

export function tellStory(input: TellInput): Promise<Story> {
  const { narrator, spend, ...rest } = input;
  const body = {
    ...rest,
    ...(narrator ? { narrator: { provider: narrator.provider, model: narrator.model } } : {}),
    ...spendBody(narrator, spend),
  };
  return call<Story>('/tell/', { method: 'POST', body: JSON.stringify(body), key: narrator?.key });
}

export async function fetchChapter(
  slug: string,
  n: number,
  narrator?: NarratorChoice,
  spend?: Spend,
): Promise<{ chapter: Chapter; saved: boolean }> {
  const body = {
    ...(narrator ? { narrator: { provider: narrator.provider, model: narrator.model } } : {}),
    ...spendBody(narrator, spend),
  };
  return call(`/${encodeURIComponent(slug)}/chapters/${n}/`, {
    method: 'POST',
    body: JSON.stringify(body),
    key: narrator?.key,
  });
}

export interface ProviderInfo {
  id: string;
  name: string;
  default_model: string;
  price: { input: number; output: number };
}

export interface ProvidersReply {
  house: { available: boolean; reason: string };
  providers: ProviderInfo[];
}

export const fetchProviders = () => call<ProvidersReply>('/providers/');

export interface CheckReply {
  provider: string;
  default_model: string;
  estimate_per_story_usd: number;
  models: { id: string; price: { input: number; output: number } }[];
}

export const checkNarrator = (provider: string, key: string) =>
  call<CheckReply>('/narrator/check/', { method: 'POST', body: JSON.stringify({ provider }), key });

export interface PlanReply {
  plan: Story['plan'] & { lens: string; length: string };
  packet: {
    subject: { ref: string; label: string; class: string; category: string; image: string };
    facts: StoryFact[];
    sources: StorySource[];
  };
  facts_hash: string;
  template: Chapter[];
  prompt: { version: string; system: string; max_tokens: number };
}

export function fetchPlan(subject_ref: string, lens = 'default', length = 'standard'): Promise<PlanReply> {
  const qs = new URLSearchParams({ subject_ref, lens, length });
  return call<PlanReply>(`/plan/?${qs}`);
}

/** Fire and forget: a play is counted once per start. */
export function markPlayed(slug: string): void {
  void call(`/${encodeURIComponent(slug)}/played/`, { method: 'POST' }).catch(() => undefined);
}

export interface RecordHit {
  ref: string;
  title: string;
  category: string;
  snippet: string;
}

export async function searchRecords(q: string, signal?: AbortSignal): Promise<RecordHit[]> {
  if (q.trim().length < 2) return [];
  const res = await fetch(apiUrl(`/api/v1/search/?${new URLSearchParams({ q, page_size: '6' })}`), {
    signal,
    credentials: 'omit',
  });
  if (!res.ok) return [];
  const body = (await res.json()) as { results?: RecordHit[] };
  return body.results ?? [];
}
