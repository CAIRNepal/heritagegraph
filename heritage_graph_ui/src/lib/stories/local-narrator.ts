/**
 * A telling made on the visitor's own device (spec 010 D12).
 *
 * The server still builds the plan and the fact packet (`GET /plan/`). The
 * browser calls an OpenAI-compatible endpoint the visitor named (Ollama, LM
 * Studio or any other), validates the output with the same rules as the server,
 * and plays it. These tellings are never sent back or saved publicly.
 */

import type { Chapter, PlanReply } from './api';
import { spokenYears } from './speech';
import { checkChapter, type PacketLike } from './validator';

export interface LocalConfig {
  baseUrl: string;
  model: string;
}

/** Only the visitor's machine or private network: a page cannot be pointed at a public host by mistake. */
export function isLocalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname;
    return (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '[::1]' ||
      h.endsWith('.local') ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    );
  } catch {
    return false;
  }
}

export function chapterPrompt(plan: PlanReply, index: number, errors?: string[]) {
  const beat = plan.plan.beats[index];
  const byId = new Map(plan.packet.facts.map((f) => [f.id, f]));
  const facts = beat.facts.map((id) => byId.get(id)).filter((f): f is NonNullable<typeof f> => !!f);
  const ents: Record<string, string> = { [plan.packet.subject.ref]: plan.packet.subject.label };
  for (const f of facts) if (f.o) ents[f.o] = f.o_label ?? '';
  const last = index === plan.plan.beats.length - 1;
  const gaps = last ? plan.plan.gaps.map((g) => g.missing) : [];
  const body: Record<string, unknown> = {
    chapter_title: beat.title,
    subject: plan.packet.subject.label,
    lens: plan.plan.lens,
    target_sentences: index === 0 ? 3 : 4,
    facts: facts.map((f) => ({ id: f.id, claim: claimOf(f, plan.packet.subject.label), confidence: f.confidence ?? 'certain' })),
    entities: Object.entries(ents).map(([ref, name]) => ({ ref, name })),
    gaps,
  };
  if (errors?.length) body.your_previous_reply_failed_these_checks = errors.slice(0, 8);
  return { user: JSON.stringify(body), packet: { ...plan.packet, facts } as PacketLike, gaps };
}

function claimOf(f: { p: string; label?: string; value?: string; dir?: string; o_label?: string }, subject: string): string {
  if (f.p === 'description') return f.value ?? '';
  if (f.p === 'attribute') return `${f.label}: ${f.value}`;
  const phrase = f.p.replace(/_/g, ' ');
  return f.dir === 'in' ? `${f.o_label} ${phrase} ${subject}` : `${subject} ${phrase} ${f.o_label}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
}

async function ask(cfg: LocalConfig, system: string, user: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: maxTokens,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error('The model on your device did not answer.');
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? '';
}

export interface LocalChapter {
  chapter: Chapter;
  /** True when the model's words failed validation twice and the plain telling is shown instead. */
  fellBack: boolean;
}

/** Chapter `index` (0-based). `fallback` is the plain telling for the same beat. */
export async function tellLocally(
  cfg: LocalConfig,
  plan: PlanReply,
  index: number,
  fallback: Chapter,
  signal?: AbortSignal,
): Promise<LocalChapter> {
  let errors: string[] | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { user, packet, gaps } = chapterPrompt(plan, index, errors);
    const out = parseJson(await ask(cfg, plan.prompt.system, user, plan.prompt.max_tokens, signal));
    const checked = checkChapter(out, packet, gaps);
    if (checked.ok) {
      const text = checked.segments.map((s) => s.text).join(' ');
      return {
        chapter: { ...fallback, segments: checked.segments, spoken_text: spokenYears(text), narrator: 'local', model: cfg.model },
        fellBack: false,
      };
    }
    errors = checked.errors;
  }
  return { chapter: fallback, fellBack: true };
}
