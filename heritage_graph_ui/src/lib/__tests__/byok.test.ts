import { describe, expect, it, vi } from 'vitest';

import { followUpFor, parseTrailers, resolveRoute, resolveStoryOffer } from '@/lib/chat/assistant-reply';
import type { NavigateAction, StoryOfferAction } from '@/lib/chat/assistantClient';
import { buildByokRequest, byokChat, ByokError, joinUrl, listByokModels } from '@/lib/llm/byok-client';
import { BYOK_CONNECT_ORIGINS, BYOK_PROVIDERS, byokProvider } from '@/lib/llm/byok-providers';
import { activeByokConfig, type ByokConfig } from '@/lib/llm/byok-store';

const openai: ByokConfig = {
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1/',
  apiStyle: 'openai',
  apiKey: 'sk-test',
  model: 'gpt-test',
  remember: false,
};
const anthropic: ByokConfig = { ...openai, providerId: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', apiStyle: 'anthropic' };

const json = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('byok request shapes', () => {
  it('joins base URL and path with one slash', () => {
    expect(joinUrl('https://a.test/v1/', '/chat/completions')).toBe('https://a.test/v1/chat/completions');
  });

  it('sends an OpenAI-compatible request with a bearer key and the system message first', () => {
    const { url, init } = buildByokRequest({ config: openai, system: 'SYS', messages: [{ role: 'user', content: 'hi' }] });
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('gpt-test');
    expect(body.messages[0]).toEqual({ role: 'system', content: 'SYS' });
  });

  it('sends an Anthropic messages request with the browser opt-in header', () => {
    const { url, init } = buildByokRequest({ config: anthropic, system: 'SYS', messages: [{ role: 'user', content: 'hi' }] });
    const h = init.headers as Record<string, string>;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(h['x-api-key']).toBe('sk-test');
    expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(h.Authorization).toBeUndefined();
    expect(JSON.parse(String(init.body)).system).toBe('SYS');
  });

  it('omits the auth header when there is no key (local servers)', () => {
    const { init } = buildByokRequest({ config: { ...openai, apiKey: '' }, system: 's', messages: [] });
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});

describe('byokChat', () => {
  it('reads OpenAI-style and Anthropic-style replies', async () => {
    const a = await byokChat({ config: openai, system: 's', messages: [], fetchImpl: json(200, { choices: [{ message: { content: ' ok ' } }] }) });
    expect(a).toBe('ok');
    const b = await byokChat({ config: anthropic, system: 's', messages: [], fetchImpl: json(200, { content: [{ type: 'text', text: 'hello' }] }) });
    expect(b).toBe('hello');
  });

  it('maps HTTP failures to codes and keeps the vendor message, never the key', async () => {
    const err = await byokChat({ config: openai, system: 's', messages: [], fetchImpl: json(401, { error: { message: 'bad key' } }) }).catch((e) => e);
    expect(err).toBeInstanceOf(ByokError);
    expect(err.code).toBe('auth');
    expect(err.details.vendor).toBe('bad key');
    expect(JSON.stringify(err.details) + err.message).not.toContain('sk-test');
  });

  it('reports an unreachable host when fetch itself fails', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const err = await byokChat({ config: openai, system: 's', messages: [], fetchImpl }).catch((e) => e);
    expect(err.code).toBe('unreachable');
    expect(err.details.host).toBe('api.openai.com');
  });

  it('treats an empty reply as an error', async () => {
    const err = await byokChat({ config: openai, system: 's', messages: [], fetchImpl: json(200, { choices: [] }) }).catch((e) => e);
    expect(err.code).toBe('empty');
  });

  it('lists model ids', async () => {
    const ids = await listByokModels(openai, json(200, { data: [{ id: 'b' }, { id: 'a' }, {}] }));
    expect(ids).toEqual(['a', 'b']);
  });
});

describe('providers and active config', () => {
  it('allows every preset origin in the CSP list', () => {
    for (const p of BYOK_PROVIDERS.filter((x) => x.baseUrl)) {
      expect(BYOK_CONNECT_ORIGINS).toContain(new URL(p.baseUrl).origin);
    }
  });

  it('falls back to the custom provider for an unknown id', () => {
    expect(byokProvider('nope').id).toBe('custom');
  });

  it('is active only when enabled and complete', () => {
    expect(activeByokConfig({ config: openai, enabled: true })).toBe(openai);
    expect(activeByokConfig({ config: openai, enabled: false })).toBeNull();
    expect(activeByokConfig({ config: { ...openai, apiKey: '' }, enabled: true })).toBeNull();
    expect(activeByokConfig({ config: { ...openai, providerId: 'ollama', apiKey: '' }, enabled: true })).not.toBeNull();
  });
});

const monuments: NavigateAction = { type: 'navigate', route_id: 'knowledge.monument', path: '/knowledge/monument', label: 'Monuments' };
const telling: NavigateAction = { type: 'navigate', route_id: 'tell', path: '/stories?tell=Q42', label: 'Story of Nyatapola' };
const tour: StoryOfferAction = { type: 'story_offer', story_id: 'durbar-squares', title: 'Durbar squares', steps: 3 };

describe('assistant reply parsing', () => {
  it('splits the STORY and ROUTE trailers', () => {
    expect(parseTrailers('Hello\nSTORY: none\nROUTE: knowledge.monument')).toEqual({
      text: 'Hello',
      route: 'knowledge.monument',
      story: null,
    });
    expect(parseTrailers('Hi\nSTORY: durbar-squares\nROUTE: none')).toEqual({ text: 'Hi', route: null, story: 'durbar-squares' });
    expect(parseTrailers('No trailer')).toEqual({ text: 'No trailer', route: null, story: null });
  });

  it('follows only routes the server listed for this turn', () => {
    const routes = { 'knowledge.monument': monuments, 'tell:Q42': telling };
    expect(resolveRoute('Knowledge.Monument', routes)).toBe(monuments);
    expect(resolveRoute('TELL:Q42', routes)).toBe(telling);
    expect(resolveRoute('tell:Q99', routes)).toBeNull();
    expect(resolveRoute('/platform-admin', routes)).toBeNull();
    expect(resolveRoute('https://evil.test', routes)).toBeNull();
    expect(resolveRoute('constructor', routes)).toBeNull();
    expect(resolveStoryOffer('durbar-squares', { 'durbar-squares': tour })).toBe(tour);
    expect(resolveStoryOffer('__proto__', { 'durbar-squares': tour })).toBeNull();
  });
});

describe('acting on a reply', () => {
  it('moves the visitor only when they asked', () => {
    expect(followUpFor('What is a monument?', [monuments])).toBeNull();
    expect(followUpFor('Is the temple open on Saturdays?', [monuments])).toBeNull();
    expect(followUpFor('Take me to the monuments', [monuments])).toEqual({ kind: 'navigate', action: monuments });
    expect(followUpFor('स्मारकहरूमा लैजानुहोस्', [monuments])).toEqual({ kind: 'navigate', action: monuments });
  });

  it('prefers story mode for a story request, then a guided story', () => {
    expect(followUpFor('What is the story library?', [telling])).toBeNull();
    expect(followUpFor('Tell me the story of Nyatapola', [monuments, telling])).toEqual({ kind: 'navigate', action: telling });
    expect(followUpFor('Tell me a story about the durbar squares', [tour])).toEqual({ kind: 'story', action: tour });
    expect(followUpFor('नेपालको कथा सुनाउनुहोस्', [tour])).toEqual({ kind: 'story', action: tour });
  });
});
