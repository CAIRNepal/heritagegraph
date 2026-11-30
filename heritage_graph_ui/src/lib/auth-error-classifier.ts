/**
 * Pure classification of auth-related failures. Only `unauthenticated` should
 * ever lead to a login redirect; `unavailable` is transient and retryable.
 */

export type AuthFailureKind =
  | 'unauthenticated'
  | 'unavailable'
  | 'forbidden'
  | 'rate_limited'
  | 'other';

/** Backend error code when Google could not be reached to verify a token. */
export const AUTH_PROVIDER_UNAVAILABLE_CODE = 'auth_provider_unavailable';

export interface HttpFailure {
  status: number;
  code?: string | null;
}

export function classifyHttpFailure({ status, code }: HttpFailure): AuthFailureKind {
  if (code === AUTH_PROVIDER_UNAVAILABLE_CODE) return 'unavailable';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate_limited';
  if (status === 408 || status >= 500) return 'unavailable';
  return 'other';
}

/** Network failure, timeout or abort: the backend was never reached. */
export function classifyThrown(error: unknown): AuthFailureKind {
  if (error instanceof Error) {
    if (
      error instanceof TypeError ||
      ['AbortError', 'TimeoutError', 'NetworkError'].includes(error.name)
    ) {
      return 'unavailable';
    }
  }
  return 'other';
}

export type RefreshFailure = 'transient' | 'permanent';

/**
 * Google token-endpoint refresh failure. Only a revoked/invalid grant (or a
 * 400/401 client error) is permanent; network errors, 5xx and 429 are transient.
 */
export function classifyGoogleRefreshFailure(input: {
  status?: number;
  error?: string | null;
  thrown?: boolean;
}): RefreshFailure {
  if (input.thrown) return 'transient';
  if (input.error === 'invalid_grant') return 'permanent';
  const status = input.status ?? 0;
  if (status === 429 || status >= 500) return 'transient';
  if (status === 400 || status === 401) return 'permanent';
  return 'transient';
}

/** JWT/session errors that mean the user must sign in again. */
const FORCED_LOGOUT_ERRORS = new Set([
  'RefreshAccessTokenError',
  'AccessTokenExpiredError',
  'IdentityInvalidError',
]);

export function isForcedLogoutError(error: unknown): boolean {
  return typeof error === 'string' && FORCED_LOGOUT_ERRORS.has(error);
}

/** JWT marker for a transient condition (never a forced logout). */
export const TRANSIENT_AUTH_ERROR = 'AuthTemporarilyUnavailable';

export type RouteAuthDecision = 'allow' | 'login';

/** Middleware gate for a protected route given the decoded JWT (or null). */
export function decideProtectedRoute(
  token: { error?: unknown } | null | undefined,
): RouteAuthDecision {
  if (!token) return 'login';
  if (isForcedLogoutError(token.error)) return 'login';
  return 'allow';
}
