import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, NetworkError, UNAVAILABLE_MESSAGE, apiFetch } from '../api-client';

function mockFetch(res: Response | Error) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (res instanceof Error) throw res;
      return res;
    }),
  );
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

afterEach(() => vi.unstubAllGlobals());

describe('apiFetch error mapping', () => {
  it('maps 401 token_invalid to a re-login message', async () => {
    mockFetch(json(401, { detail: 'bad token', code: 'token_invalid' }));
    const err = await apiFetch('http://x/').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('unauthenticated');
    expect(err.message).toMatch(/sign in again/i);
  });

  it('maps 503 to a retryable unavailable error, not a re-login message', async () => {
    mockFetch(json(503, { detail: 'x', code: 'auth_provider_unavailable' }, { 'Retry-After': '5' }));
    const err = await apiFetch('http://x/').catch((e) => e);
    expect(err.kind).toBe('unavailable');
    expect(err.retryable).toBe(true);
    expect(err.message).toBe(UNAVAILABLE_MESSAGE);
  });

  it('maps 502 with an HTML body to unavailable', async () => {
    mockFetch(new Response('<html>Bad gateway</html>', { status: 502 }));
    const err = await apiFetch('http://x/').catch((e) => e);
    expect(err.kind).toBe('unavailable');
    expect(err.message).toBe(UNAVAILABLE_MESSAGE);
  });

  it('keeps 403 distinct from re-login', async () => {
    mockFetch(json(403, { detail: 'nope' }));
    const err = await apiFetch('http://x/').catch((e) => e);
    expect(err.kind).toBe('forbidden');
    expect(err.message).not.toMatch(/sign in again/i);
  });

  it('maps a network failure to a NetworkError flagged unavailable', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    const err = await apiFetch('http://x/').catch((e) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(err.kind).toBe('unavailable');
  });
});
