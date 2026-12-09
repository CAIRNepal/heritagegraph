// src/lib/auth.ts
import { NextAuthOptions, User } from 'next-auth';
import { JWT } from 'next-auth/jwt';
import CredentialsProvider from 'next-auth/providers/credentials';
import GoogleProvider from 'next-auth/providers/google';
import { describeSessionAuthError } from '@/lib/auth-errors';
import { getInternalBackendUrl } from '@/lib/api-base';
import { internalApiUserInfoPath, internalDataApiPath } from '@/lib/api-paths';
import {
  TRANSIENT_AUTH_ERROR,
  classifyGoogleRefreshFailure,
  isForcedLogoutError,
  classifyHttpFailure,
} from '@/lib/auth-error-classifier';
import { decideIdentityRefresh, type FreshIdentity } from '@/lib/identity-refresh';

/** True when NextAuth can register the Google provider (both env vars set). */
export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

/**
 * Dev email login, gated per deployment mode (requires backend HERITAGEGRAPH_DEV_AUTH):
 * - development (`next dev`): on when NEXT_PUBLIC_DEV_AUTH=true
 * - staging (NEXT_PUBLIC_APP_ENV=staging): on when NEXT_PUBLIC_DEV_AUTH=true; the
 *   backend additionally restricts it to DEV_AUTH_ALLOWED_EMAILS
 * - production: always off
 */
export function isDevAuthEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_DEV_AUTH?.trim().toLowerCase() !== 'true') {
    return false;
  }
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV?.trim().toLowerCase();
  if (appEnv === 'production') return false;
  if (appEnv === 'staging') return true;
  return process.env.NODE_ENV === 'development';
}

const providers: NextAuthOptions['providers'] = [];

if (isGoogleOAuthConfigured()) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          access_type: 'offline',
          // `consent` is required for Google to return a refresh_token on every
          // sign-in; without it (e.g. plain `select_account`) the token cannot be
          // refreshed and the session silently breaks after ~1h, 403-ing the
          // dashboard and contribute pages. `select_account` keeps the picker.
          prompt: 'consent select_account',
          scope: 'openid email profile',
        },
      },
    }),
  );
}

if (isDevAuthEnabled()) {
  providers.push(
    CredentialsProvider({
      id: 'dev-credentials',
      name: 'Dev Sign-in',
      credentials: {
        email: { label: 'Email', type: 'email', placeholder: 'dev@heritagegraph.local' },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        if (!email) {
          return null;
        }

        const response = await fetch(`${getInternalBackendUrl()}/api/dev/login/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });

        if (!response.ok) {
          // NextAuth reports a thrown error's message as `result.error`; a
          // bare `null` becomes the generic "CredentialsSignin" and the login
          // page cannot tell a throttle from a misconfigured backend.
          if (response.status === 429) throw new Error('DevLoginThrottled');
          if (response.status === 403) throw new Error('DevLoginNotAllowed');
          return null;
        }

        const data = (await response.json()) as { access?: string; refresh?: string };
        if (!data.access) {
          return null;
        }

        return {
          id: email,
          email,
          accessToken: data.access,
          refreshToken: data.refresh,
        } as User & { accessToken: string; refreshToken?: string };
      },
    }),
  );
}

function jwtExpMs(jwt: string | undefined | null): number | null {
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

const HANDSHAKE_RETRYABLE = new Set([502, 503, 504, 429]);

function logHandshakeFailure(url: string, status: number, bodySnippet: string): void {
  const safeSnippet = bodySnippet.replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]');
  console.warn('[next-auth] Django handshake non-OK response', {
    url,
    status,
    bodySnippet: safeSnippet.slice(0, 240),
  });
}

/** Try access token first, then ID token — Django accepts both. */
async function backendGet(
  url: string,
  accessToken: string | undefined,
  idToken?: string | undefined,
): Promise<Response> {
  const tryTokens = [accessToken, idToken].filter(
    (t, i, arr): t is string => Boolean(t) && arr.indexOf(t) === i,
  );
  let last = new Response(null, { status: 401 });
  for (const bearer of tryTokens) {
    last = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/json',
      },
    });
    if (last.ok) return last;
    if (last.status !== 401 && last.status !== 403) return last;
  }
  return last;
}

async function backendGetWithHandshakeRetry(
  url: string,
  accessToken: string | undefined,
  idToken?: string | undefined,
): Promise<Response> {
  const maxAttempts = 3;
  let last: Response = new Response(null, { status: 503 });
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    last = await backendGet(url, accessToken, idToken);
    if (last.ok || !HANDSHAKE_RETRYABLE.has(last.status)) {
      return last;
    }
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  return last;
}

async function fetchRoleSnapshot(accessToken: string): Promise<{
  groups?: string[];
  is_staff?: boolean;
} | null> {
  try {
    const response = await fetch(internalApiUserInfoPath(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as { groups?: string[]; is_staff?: boolean };
  } catch {
    return null;
  }
}

const IDENTITY_RECHECK_TIMEOUT_MS = 3000;

/** Best-effort read of the Django profile; never throws. */
async function fetchFreshIdentity(accessToken: string): Promise<FreshIdentity> {
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  const get = (url: string) =>
    fetch(url, { headers, signal: AbortSignal.timeout(IDENTITY_RECHECK_TIMEOUT_MS) });
  try {
    const [info, me] = await Promise.all([
      get(internalApiUserInfoPath()),
      get(internalDataApiPath('user', 'me')),
    ]);
    for (const res of [info, me]) {
      if (!res.ok) {
        return classifyHttpFailure({ status: res.status }) === 'unauthenticated'
          ? { kind: 'unauthenticated' }
          : { kind: 'unavailable' };
      }
    }
    const infoBody = (await info.json()) as { groups?: string[]; is_staff?: boolean };
    const meBody = (await me.json()) as { user_id?: string };
    return {
      kind: 'ok',
      id: meBody.user_id,
      groups: infoBody.groups ?? [],
      isStaff: Boolean(infoBody.is_staff),
    };
  } catch {
    return { kind: 'unavailable' };
  }
}

/** Re-validate the cached Django identity; a stale id/role never outlives a DB reset. */
async function recheckIdentity(token: JWT): Promise<JWT> {
  if (!token.accessToken) return token;
  const decision = decideIdentityRefresh(
    { id: token.id, groups: token.groups, isStaff: token.isStaff },
    await fetchFreshIdentity(token.accessToken),
  );
  if (decision.action === 'update') {
    return {
      ...token,
      id: decision.identity.id,
      groups: decision.identity.groups,
      isStaff: decision.identity.isStaff,
    };
  }
  if (decision.action === 'relogin') {
    return {
      ...token,
      error: 'IdentityInvalidError',
      errorDescription: describeSessionAuthError('IdentityInvalidError'),
    };
  }
  return token;
}

async function refreshGoogleAccessToken(token: JWT): Promise<JWT> {
  const transient = (): JWT => ({
    ...token,
    error: TRANSIENT_AUTH_ERROR,
    errorDescription: describeSessionAuthError(TRANSIENT_AUTH_ERROR),
  });
  const permanent = (): JWT => ({
    ...token,
    error: 'RefreshAccessTokenError',
    errorDescription: describeSessionAuthError('RefreshAccessTokenError'),
  });

  let response: Response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken as string,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Network error/timeout: keep the session and retry on the next call.
    return transient();
  }

  const refreshed = await response.json().catch(() => ({}));

  if (!response.ok) {
    return classifyGoogleRefreshFailure({ status: response.status, error: refreshed?.error }) ===
      'permanent'
      ? permanent()
      : transient();
  }

  const { error: _e, errorDescription: _d, ...rest } = token;
  return recheckIdentity({
    ...rest,
    accessToken: refreshed.access_token,
    accessTokenExpires: Date.now() + refreshed.expires_in * 1000,
    refreshToken: refreshed.refresh_token ?? token.refreshToken,
  });
}

export const authOptions: NextAuthOptions = {
  providers,
  session: { strategy: 'jwt' },
  pages: {
    error: '/auth/error',
  },

  callbacks: {
    /**
     * After Google OAuth succeeds, verify the token against Django so user provisioning runs
     * before we issue a session. Dev credentials skip this (backend already issued JWT).
     */
    async signIn({ account, user }) {
      if (account?.provider === 'dev-credentials') {
        return true;
      }

      if (account?.provider !== 'google') {
        return true;
      }

      const accessToken = account.access_token;
      const idToken = (account as { id_token?: string }).id_token;
      if (!accessToken && !idToken) {
        return '/auth/login?error=Configuration';
      }

      // Trailing slash matches Django's registered route; without it APPEND_SLASH
      // can 301 and strip Authorization on some proxies.
      const testUrl = `${internalDataApiPath('testme')}/`;

      try {
        const response = await backendGetWithHandshakeRetry(testUrl, accessToken, idToken);
        const bodyText = await response.text();

        if (!response.ok) {
          logHandshakeFailure(testUrl, response.status, bodyText);
          if (response.status === 401 || response.status === 403) {
            return '/auth/login?error=BACKEND_REJECTED';
          }
          if (response.status >= 500) {
            return '/auth/login?error=BACKEND_UNAVAILABLE';
          }
          if (response.status === 404) {
            return '/auth/login?error=BACKEND_HANDSHAKE_NOT_FOUND';
          }
          if (
            response.status === 400 &&
            /disallowedhost|invalid http_host/i.test(bodyText)
          ) {
            return '/auth/login?error=BACKEND_DISALLOWED_HOST';
          }
          // Other 400s are not Host errors (mis-mapped previously); surface the
          // generic sync message so operators check GOOGLE_CLIENT_ID / logs.
          if (response.status === 400) {
            return '/auth/login?error=BACKEND_SYNC';
          }
          return '/auth/login?error=BACKEND_SYNC';
        }

        try {
          const meResp = await backendGet(
            internalDataApiPath('user', 'me'),
            accessToken,
            idToken,
          );
          if (meResp.ok) {
            const meData = await meResp.json();
            if (meData.user_id) {
              (user as { id?: string }).id = meData.user_id;
            }
            if (meData.username) {
              (user as { username?: string }).username = meData.username;
            }
            if (meData.slug) {
              (user as { slug?: string }).slug = meData.slug;
            }
          }
        } catch {
          /* profile enrichment is best-effort */
        }
      } catch {
        return '/auth/login?error=BACKEND_UNREACHABLE';
      }

      return true;
    },

    async jwt({ token, account, user, trigger }) {
      if (account && user) {
        token.email = user.email;
        token.name = user.name;
        token.picture = user.image;
        token.id = (user as { id?: string }).id || token.id || undefined;
        token.username =
          (user as { username?: string }).username || user.email || undefined;
        token.slug = (user as { slug?: string }).slug ?? undefined;

        if (account.provider === 'dev-credentials') {
          const devUser = user as User & { accessToken?: string; refreshToken?: string };
          token.accessToken = devUser.accessToken;
          token.refreshToken = devUser.refreshToken;
          token.accessTokenExpires =
            jwtExpMs(devUser.accessToken) ?? Date.now() + 3600 * 1000;
          token.authProvider = 'dev';
        } else {
          token.accessToken = account.access_token;
          token.refreshToken = account.refresh_token;
          token.accessTokenExpires = account.expires_at
            ? account.expires_at * 1000
            : jwtExpMs(account.access_token) ?? Date.now() + 3600 * 1000;
          token.authProvider = 'google';
        }

        if (token.accessToken) {
          const roleInfo = await fetchRoleSnapshot(token.accessToken as string);
          if (roleInfo) {
            token.groups = roleInfo.groups;
            token.isStaff = roleInfo.is_staff;
          }
        }

        return token;
      }

      // Client-triggered `update()` (backend 401 seen, or banner retry): re-check identity.
      if (trigger === 'update' && !isForcedLogoutError(token.error)) {
        // Clears a transient marker so the next check starts fresh.
        const { error: _te, errorDescription: _td, ...base } = token;
        if (Date.now() < (base.accessTokenExpires ?? 0)) {
          return recheckIdentity(base);
        }
        token = base;
      }

      if (Date.now() < (token.accessTokenExpires ?? 0)) {
        return token;
      }

      if (token.authProvider === 'google' && token.refreshToken) {
        return refreshGoogleAccessToken(token);
      }

      if (token.accessTokenExpires != null && Date.now() >= token.accessTokenExpires) {
        return {
          ...token,
          error: 'AccessTokenExpiredError',
          errorDescription: describeSessionAuthError('AccessTokenExpiredError'),
        };
      }

      return token;
    },

    async session({ session, token }) {
      session.user = session.user || {};
      session.user.id = token.id as string | undefined;
      session.user.email = token.email as string;
      session.user.name = token.name as string;
      session.user.image = token.picture as string | undefined;
      session.user.username = token.username as string | null;
      session.user.slug = token.slug as string | null;
      session.accessToken = token.accessToken as string | undefined;
      session.user.groups = token.groups as string[] | undefined;
      session.user.isStaff = token.isStaff as boolean | undefined;

      if (token.error) {
        session.error = token.error as string;
        session.errorDescription =
          (token.errorDescription as string | undefined) ||
          describeSessionAuthError(token.error as string);
      } else {
        delete session.error;
        delete session.errorDescription;
      }

      return session;
    },
  },

  debug: process.env.NEXTAUTH_DEBUG === 'true',
};
