import { describe, expect, it } from 'vitest';

import {
  classifyGoogleRefreshFailure,
  classifyHttpFailure,
  classifyThrown,
  decideProtectedRoute,
} from '../auth-error-classifier';

describe('classifyHttpFailure', () => {
  const table: Array<[string, { status: number; code?: string }, string]> = [
    ['401 token_invalid', { status: 401, code: 'token_invalid' }, 'unauthenticated'],
    ['401 no code', { status: 401 }, 'unauthenticated'],
    ['403', { status: 403 }, 'forbidden'],
    ['429', { status: 429 }, 'rate_limited'],
    ['500', { status: 500 }, 'unavailable'],
    ['502', { status: 502 }, 'unavailable'],
    ['503', { status: 503 }, 'unavailable'],
    ['504', { status: 504 }, 'unavailable'],
    ['503 provider unavailable', { status: 503, code: 'auth_provider_unavailable' }, 'unavailable'],
    ['404', { status: 404 }, 'other'],
    ['400', { status: 400 }, 'other'],
  ];
  it.each(table)('%s', (_n, input, expected) => {
    expect(classifyHttpFailure(input)).toBe(expected);
  });
});

describe('classifyThrown', () => {
  it('treats network, timeout and abort as unavailable', () => {
    expect(classifyThrown(new TypeError('Failed to fetch'))).toBe('unavailable');
    expect(classifyThrown(new DOMException('t', 'TimeoutError'))).toBe('unavailable');
    expect(classifyThrown(new DOMException('a', 'AbortError'))).toBe('unavailable');
  });
  it('treats unknown values as other', () => {
    expect(classifyThrown(new Error('boom'))).toBe('other');
    expect(classifyThrown('x')).toBe('other');
  });
});

describe('classifyGoogleRefreshFailure', () => {
  it('network errors are transient', () => {
    expect(classifyGoogleRefreshFailure({ thrown: true })).toBe('transient');
  });
  it('Google 5xx and 429 are transient', () => {
    expect(classifyGoogleRefreshFailure({ status: 503 })).toBe('transient');
    expect(classifyGoogleRefreshFailure({ status: 500 })).toBe('transient');
    expect(classifyGoogleRefreshFailure({ status: 429 })).toBe('transient');
  });
  it('invalid_grant and 401 are permanent', () => {
    expect(classifyGoogleRefreshFailure({ status: 400, error: 'invalid_grant' })).toBe('permanent');
    expect(classifyGoogleRefreshFailure({ status: 401 })).toBe('permanent');
  });
});

describe('decideProtectedRoute', () => {
  it('redirects without a token', () => {
    expect(decideProtectedRoute(null)).toBe('login');
  });
  it('redirects on permanent session errors', () => {
    expect(decideProtectedRoute({ error: 'RefreshAccessTokenError' })).toBe('login');
    expect(decideProtectedRoute({ error: 'AccessTokenExpiredError' })).toBe('login');
    expect(decideProtectedRoute({ error: 'IdentityInvalidError' })).toBe('login');
  });
  it('allows a transient unavailable state', () => {
    expect(decideProtectedRoute({ error: 'AuthTemporarilyUnavailable' })).toBe('allow');
  });
  it('allows a healthy token', () => {
    expect(decideProtectedRoute({})).toBe('allow');
  });
});
