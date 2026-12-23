/**
 * Calls the visitor's own model provider straight from the browser.
 *
 * The API key goes only to the provider's base URL. It is never attached to a
 * HeritageGraph API request, logged, or put in an error message.
 */

import type { ByokConfig } from './byok-store';

export type ByokMessage = { role: 'user' | 'assistant'; content: string };

export interface ByokChatArgs {
  config: Pick<ByokConfig, 'baseUrl' | 'apiStyle' | 'apiKey' | 'model'>;
  system: string;
  messages: ByokMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** For tests. */
  fetchImpl?: typeof fetch;
}

export type ByokErrorCode = 'unreachable' | 'timeout' | 'auth' | 'notFound' | 'rateLimit' | 'http' | 'empty';

/** A failure the UI can translate: `code` picks the message, the rest fills it. */
export class ByokError extends Error {
  constructor(
    readonly code: ByokErrorCode,
    readonly details: { status?: number; host?: string; vendor?: string } = {},
  ) {
    super(`byok:${code}`);
    this.name = 'ByokError';
  }
}

const DEFAULT_TIMEOUT_MS = 90_000;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function joinUrl(base: string, path: string): string {
  return `${base.trim().replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function headersFor(config: ByokChatArgs['config']): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = config.apiKey.trim();
  if (config.apiStyle === 'anthropic') {
    h['anthropic-version'] = '2023-06-01';
    // Anthropic refuses browser calls unless the caller opts in; the key here
    // is the visitor's own, so exposing it to their own browser is the point.
    h['anthropic-dangerous-direct-browser-access'] = 'true';
    if (key) h['x-api-key'] = key;
  } else if (key) {
    h.Authorization = `Bearer ${key}`;
  }
  return h;
}

/** The request a vendor expects, without sending it (exported for tests). */
export function buildByokRequest(args: ByokChatArgs): { url: string; init: RequestInit } {
  const { config, system, messages, maxTokens = 1200, temperature = 0.3 } = args;
  if (config.apiStyle === 'anthropic') {
    return {
      url: joinUrl(config.baseUrl, 'messages'),
      init: {
        method: 'POST',
        headers: headersFor(config),
        body: JSON.stringify({
          model: config.model.trim(),
          max_tokens: maxTokens,
          temperature,
          system,
          messages,
        }),
      },
    };
  }
  return {
    url: joinUrl(config.baseUrl, 'chat/completions'),
    init: {
      method: 'POST',
      headers: headersFor(config),
      body: JSON.stringify({
        model: config.model.trim(),
        max_tokens: maxTokens,
        temperature,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
    },
  };
}

function textFrom(apiStyle: ByokConfig['apiStyle'], body: unknown): string {
  const b = body as Record<string, unknown> | null;
  if (!b) return '';
  if (apiStyle === 'anthropic') {
    const content = Array.isArray(b.content) ? (b.content as { type?: string; text?: string }[]) : [];
    return content
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('')
      .trim();
  }
  const choices = Array.isArray(b.choices) ? (b.choices as { message?: { content?: unknown } }[]) : [];
  const content = choices[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  // Some OpenAI-compatible servers return content parts.
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text) : ''))
      .join('')
      .trim();
  }
  return '';
}

function vendorMessage(body: unknown): string | null {
  const b = body as { error?: unknown; message?: unknown } | null;
  if (!b) return null;
  if (typeof b.error === 'string') return b.error;
  if (b.error && typeof b.error === 'object' && 'message' in b.error) {
    const m = (b.error as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  if (typeof b.message === 'string') return b.message;
  return null;
}

function statusError(status: number, body: unknown): ByokError {
  const vendor = vendorMessage(body)?.slice(0, 200) ?? undefined;
  const code: ByokErrorCode =
    status === 401 || status === 403 ? 'auth' : status === 404 ? 'notFound' : status === 429 ? 'rateLimit' : 'http';
  return new ByokError(code, { status, vendor });
}

async function withTimeout<T>(
  outer: AbortSignal | undefined,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const inner = new AbortController();
  const t = setTimeout(() => inner.abort(), timeoutMs);
  const onAbort = () => inner.abort();
  outer?.addEventListener('abort', onAbort);
  try {
    return await run(inner.signal);
  } finally {
    clearTimeout(t);
    outer?.removeEventListener('abort', onAbort);
  }
}

/** One completion from the visitor's provider; returns the reply text. */
export async function byokChat(args: ByokChatArgs): Promise<string> {
  const doFetch = args.fetchImpl ?? fetch;
  const { url, init } = buildByokRequest(args);
  return withTimeout(args.signal, args.timeoutMs ?? DEFAULT_TIMEOUT_MS, async (signal) => {
    let res: Response;
    try {
      res = await doFetch(url, { ...init, signal });
    } catch {
      if (signal.aborted) throw new ByokError('timeout');
      // A CORS or CSP block, a wrong host or a local server that is not running
      // all look the same from here.
      throw new ByokError('unreachable', { host: hostOf(url) });
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) throw statusError(res.status, body);
    const text = textFrom(args.config.apiStyle, body);
    if (!text) throw new ByokError('empty');
    return text;
  });
}

/** Model ids the provider offers, for the settings form. Empty when it does not say. */
export async function listByokModels(
  config: ByokChatArgs['config'],
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const url = joinUrl(config.baseUrl, 'models');
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: headersFor(config) });
  } catch {
    throw new ByokError('unreachable', { host: hostOf(url) });
  }
  const body = (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
  if (!res.ok) throw statusError(res.status, body);
  return (body?.data ?? [])
    .map((m) => (typeof m.id === 'string' ? m.id : ''))
    .filter(Boolean)
    .sort();
}
