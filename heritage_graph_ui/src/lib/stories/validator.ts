/**
 * Browser port of apps/stories/validator.py (spec 010 D6, D12).
 *
 * Used for tellings made on the visitor's own device, where the server never
 * sees the model's output. Same six rules and the same voice lists
 * (grammar.generated.ts), so a sentence passes here exactly when it would pass
 * on the server. Proper-noun matching uses an edit-distance ratio in place of
 * Python's difflib; the cutoff is the same.
 */

import { STORY_GRAMMAR } from './grammar.generated';
import type { Segment, StoryFact, StorySource } from './api';

export const MAX_SENTENCE_CHARS = 280;
export const MAX_SENTENCES = 8;

const BANNED: readonly string[] = STORY_GRAMMAR.voice.banned;
const HEDGES = STORY_GRAMMAR.voice.hedges as Record<string, readonly string[]>;
const RISK_ORDER = ['speculative', 'uncertain', 'likely'] as const;
const COMMON_CAPS = new Set(
  'records some one it its the a an this that there these those he she they no today in at on by for from with and but as is was are were'.split(' '),
);

const MENTION_RE = /\{\{([^|{}]{1,80})\|([^{}]{1,120})\}\}/g;
const NUMBER_RE = /\d[\d,.]*/g;
const WORD_RE = /[\p{L}][\p{L}\p{N}_'’-]*/gu;

export interface PacketLike {
  subject: { ref: string; label: string; class?: string };
  facts: StoryFact[];
  sources?: StorySource[];
}

export function norm(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
}

function ratio(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

function close(token: string, vocab: Set<string>): boolean {
  if (vocab.has(token)) return true;
  for (const v of vocab) if (ratio(token, v) >= 0.85) return true;
  return false;
}

function vocabulary(p: PacketLike): Set<string> {
  const out = new Set<string>();
  const parts = [p.subject.label, p.subject.class ?? ''];
  for (const f of p.facts) parts.push(f.label ?? '', f.value ?? '', f.o_label ?? '');
  for (const part of parts) for (const w of part.match(WORD_RE) ?? []) out.add(norm(w));
  return out;
}

function entities(p: PacketLike): Map<string, string> {
  const out = new Map<string, string>([[p.subject.ref, p.subject.label]]);
  for (const f of p.facts) if (f.o) out.set(f.o, f.o_label ?? '');
  return out;
}

function factText(f: StoryFact): string {
  return [f.label, f.value, (f as { when?: string }).when, f.o_label].filter(Boolean).join(' ');
}

export interface RawSentence {
  text?: unknown;
  facts?: unknown;
}

export function checkSentence(
  raw: RawSentence,
  packet: PacketLike,
  gaps: string[],
  vocab: Set<string>,
  ents: Map<string, string>,
): { segment: Segment | null; errors: string[] } {
  if (typeof raw?.text !== 'string' || !Array.isArray(raw.facts)) {
    return { segment: null, errors: ['a sentence is not {text, facts}'] };
  }
  const text = raw.text.trim();
  const cited = raw.facts as unknown[];
  const byId = new Map(packet.facts.map((f) => [f.id, f]));
  const errors: string[] = [];
  const label = JSON.stringify(text.slice(0, 50));

  const plainCheck = text.replace(MENTION_RE, (_m, _r, shown: string) => shown);
  if (gaps.includes(plainCheck) && cited.length === 0) {
    return { segment: { text: plainCheck, facts: [], mentions: [], tone: 'gap' }, errors: [] };
  }

  if (cited.length === 0) errors.push(`${label}: cites no fact`);
  const citedFacts: StoryFact[] = [];
  for (const fid of cited) {
    const f = typeof fid === 'string' ? byId.get(fid) : undefined;
    if (!f) errors.push(`${label}: cites unknown fact ${JSON.stringify(fid)}`);
    else citedFacts.push(f);
  }

  const mentions: Segment['mentions'] = [];
  let plain = '';
  let pos = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    const idx = m.index ?? 0;
    plain += text.slice(pos, idx);
    const ref = m[1].trim();
    const shown = m[2].trim();
    const want = ents.get(ref);
    if (want === undefined) errors.push(`${label}: mentions unknown entity ${JSON.stringify(ref)}`);
    else if (norm(shown) !== norm(want)) errors.push(`${label}: ${JSON.stringify(shown)} is not the recorded name ${JSON.stringify(want)}`);
    else mentions.push({ ref, label: want, start: plain.length, end: plain.length + want.length });
    plain += shown;
    pos = idx + m[0].length;
  }
  plain += text.slice(pos);
  if (/\{\{|\}\}|<|>|http/.test(plain)) errors.push(`${label}: contains markup or a link`);

  const allowedNums = new Set((citedFacts.map(factText).join(' ').match(NUMBER_RE) ?? []).map((n) => n.replace(/^[,.]+|[,.]+$/g, '')));
  for (const n of plain.match(NUMBER_RE) ?? []) {
    const bare = n.replace(/^[,.]+|[,.]+$/g, '');
    if (!allowedNums.has(bare)) errors.push(`${label}: number ${JSON.stringify(bare)} is not in a cited fact`);
  }

  const words = plain.match(WORD_RE) ?? [];
  words.forEach((w, i) => {
    if (i && /^\p{Lu}/u.test(w) && !COMMON_CAPS.has(norm(w)) && !close(norm(w), vocab)) {
      errors.push(`${label}: ${JSON.stringify(w)} is not in the packet`);
    }
  });

  const levels = new Set(citedFacts.map((f) => f.confidence ?? 'certain'));
  for (const level of RISK_ORDER) {
    if (levels.has(level)) {
      const low = plain.toLowerCase();
      if (!HEDGES[level].some((h) => low.includes(h))) errors.push(`${label}: a ${level} fact needs wording like ${JSON.stringify(HEDGES[level][0])}`);
      break;
    }
  }

  const low = plain.toLowerCase();
  for (const bad of BANNED) if (low.includes(bad)) errors.push(`${label}: uses banned wording ${JSON.stringify(bad)}`);
  if (plain.length > MAX_SENTENCE_CHARS || !plain) errors.push(`${label}: wrong length`);

  if (errors.length) return { segment: null, errors };
  const tone = RISK_ORDER.find((l) => levels.has(l)) ?? 'plain';
  return { segment: { text: plain, facts: citedFacts.map((f) => f.id), mentions, tone }, errors: [] };
}

export interface Checked {
  ok: boolean;
  segments: Segment[];
  errors: string[];
}

export function checkChapter(output: unknown, packet: PacketLike, gaps: string[] = []): Checked {
  const sentences = (output as { sentences?: unknown } | null)?.sentences;
  if (!Array.isArray(sentences) || sentences.length === 0) return { ok: false, segments: [], errors: ['no sentences'] };
  if (sentences.length > MAX_SENTENCES) return { ok: false, segments: [], errors: [`more than ${MAX_SENTENCES} sentences`] };
  const vocab = vocabulary(packet);
  const ents = entities(packet);
  const segments: Segment[] = [];
  const errors: string[] = [];
  for (const raw of sentences) {
    const r = checkSentence(raw as RawSentence, packet, gaps, vocab, ents);
    if (r.errors.length) errors.push(...r.errors);
    else if (r.segment) segments.push(r.segment);
  }
  return { ok: segments.length > 0 && errors.length === 0, segments, errors };
}
