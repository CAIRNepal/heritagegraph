import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkNarrator, fetchChapter, fetchLibrary, fetchStory, StoryApiError, tellStory } from '../api';
import { overCeiling, resetSpend, addSpend, DEFAULTS, spendNow } from '../settings';

const SECRET = 'sk-test-SECRET-123';
let calls: { url: string; init: RequestInit }[] = [];

function reply(status: number, body: unknown) {
  return vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
}

beforeEach(() => {
  calls = [];
});
afterEach(() => vi.unstubAllGlobals());

const header = (i: number, name: string) => (calls[i].init.headers as Record<string, string>)[name];

describe('story api client', () => {
  it('sends the key only in X-HG-Narrator-Key, never in the URL or body', async () => {
    vi.stubGlobal('fetch', reply(200, { slug: 's', chapters: [], cost_usd: 0 }));
    await tellStory({ subject_ref: 'hg-monument-1', narrator: { provider: 'openai', model: 'm', key: SECRET }, spend: { ceiling_usd: 0.05, spent_usd: 0 } });
    expect(header(0, 'X-HG-Narrator-Key')).toBe(SECRET);
    expect(calls[0].url).not.toContain(SECRET);
    expect(String(calls[0].init.body)).not.toContain(SECRET);
  });

  it('sends no key header on library reads, or when the visitor has no key', async () => {
    vi.stubGlobal('fetch', reply(200, { results: [] }));
    await fetchLibrary({ category: 'monuments' });
    await fetchStory('x');
    await fetchChapter('x', 2);
    await tellStory({ subject_ref: 'hg-monument-1', narrator: { provider: 'template' } });
    for (let i = 0; i < calls.length; i++) expect(header(i, 'X-HG-Narrator-Key')).toBeUndefined();
  });

  it('sends the ceiling and spend only together with a key', async () => {
    vi.stubGlobal('fetch', reply(200, { chapter: {}, saved: true }));
    await fetchChapter('x', 2, { provider: 'openai', key: SECRET }, { ceiling_usd: 0.05, spent_usd: 0.01 });
    await fetchChapter('x', 3, undefined, { ceiling_usd: 0.05, spent_usd: 0.01 });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ ceiling_usd: 0.05, spent_usd: 0.01 });
    expect(JSON.parse(String(calls[1].init.body))).not.toHaveProperty('ceiling_usd');
  });

  it('never logs the key', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    vi.stubGlobal('fetch', reply(401, { code: 'bad_key', detail: 'That key was not accepted.' }));
    await checkNarrator('openai', SECRET).catch(() => undefined);
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(SECRET);
    spies.forEach((s) => s.mockRestore());
  });

  it('turns a 402 ceiling refusal into an error carrying the numbers', async () => {
    vi.stubGlobal('fetch', reply(402, { code: 'ceiling', detail: 'Past your ceiling.', estimate_usd: 0.002, remaining_usd: 0.001 }));
    const err = await fetchChapter('x', 2, { provider: 'openai', key: SECRET }, { ceiling_usd: 0.05, spent_usd: 0.049 }).catch((e) => e);
    expect(err).toBeInstanceOf(StoryApiError);
    expect(err).toMatchObject({ status: 402, code: 'ceiling', extra: { estimate_usd: 0.002, remaining_usd: 0.001 } });
  });

  it('reports a network failure without leaking anything', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error(`boom ${SECRET}`))));
    const err = await fetchStory('x').catch((e) => e);
    expect(err.code).toBe('network');
    expect(err.message).not.toContain(SECRET);
  });
});

describe('ceiling logic', () => {
  beforeEach(() => resetSpend());
  it('is crossed when spend plus the next chapter passes the ceiling', () => {
    const s = { ...DEFAULTS, ceilingUsd: 0.01 };
    expect(overCeiling(s, 0.002)).toBe(false);
    addSpend(0.009);
    expect(overCeiling(s, 0.002)).toBe(true);
    expect(overCeiling(s, 0.0005)).toBe(false);
  });
  it('ignores negative spend and reports what the API needs', () => {
    addSpend(-1);
    addSpend(0.003);
    expect(spendNow({ ...DEFAULTS, ceilingUsd: 0.05 })).toEqual({ ceiling_usd: 0.05, spent_usd: 0.003 });
  });
});
