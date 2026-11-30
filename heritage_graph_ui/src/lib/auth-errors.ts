/**
 * User-facing copy for NextAuth flows, URL ?error= params, and session.token errors.
 * Used by the login page, /auth/error, and the global session monitor.
 */

/** Query param values set from `signIn` when the Django handshake fails */
export type HeritageAuthErrorCode =
  | 'BACKEND_REJECTED'
  | 'BACKEND_UNAVAILABLE'
  | 'BACKEND_UNREACHABLE'
  | 'BACKEND_HANDSHAKE_NOT_FOUND'
  | 'BACKEND_DISALLOWED_HOST'
  | 'BACKEND_SYNC';

const HERITAGE_AUTH_MESSAGES: Record<HeritageAuthErrorCode, string> = {
  BACKEND_REJECTED:
    'The server could not verify your Google token. Use the same Google OAuth client on the Next.js app and Django, ensure GOOGLE_CLIENT_ID is set on the backend service (not only the frontend), and try again.',
  BACKEND_DISALLOWED_HOST:
    'The API rejected the sign-in handshake (400). On Dokploy, set ALLOWED_HOSTS to your public API hostname plus `backend`, and keep INTERNAL_BACKEND_URL=http://backend:8000 on the frontend container.',
  BACKEND_UNAVAILABLE:
    'The HeritageGraph API returned an error while signing you in. Please try again in a few minutes.',
  BACKEND_UNREACHABLE:
    'The app could not reach the HeritageGraph API during sign-in. If you use Docker, check INTERNAL_BACKEND_URL. Locally, ensure Django is running and reachable from the Next.js server.',
  BACKEND_HANDSHAKE_NOT_FOUND:
    'The sign-in handshake URL was not found on the API (404). Check deploy routing, that Django serves GET /data/api/testme/, and that INTERNAL_BACKEND_URL points at the API root without a wrong path prefix.',
  BACKEND_SYNC:
    'Sign-in with Google succeeded, but the HeritageGraph API returned an unexpected error during the token handshake. Check API logs for GET /data/api/testme/ (status and body), then verify GOOGLE_CLIENT_ID on the backend, ALLOWED_HOSTS, and INTERNAL_BACKEND_URL.',
};

/** NextAuth `error` query values documented at https://next-auth.js.org/configuration/pages */
const NEXTAUTH_ERROR_MESSAGES: Record<string, string> = {
  Configuration:
    'Authentication is misconfigured. Verify NEXTAUTH_URL, NEXTAUTH_SECRET, OAuth client ID and secret, and callback URLs in the provider console.',
  AccessDenied: 'Access was denied or you cancelled sign-in.',
  Verification: 'The sign-in link is no longer valid or has expired.',
  OAuthSignin: 'Could not start sign-in with the provider. Try again in a moment.',
  OAuthCallback:
    'Google rejected the redirect. In Google Cloud Console, add the authorized redirect URI that matches your app (e.g. https://your-host/api/auth/callback/google) and ensure NEXTAUTH_URL matches the site origin.',
  OAuthCreateAccount: 'Could not create an account from this provider sign-in.',
  EmailCreateAccount: 'Could not create an account from email sign-in.',
  Callback: 'Something went wrong during the sign-in callback.',
  OAuthAccountNotLinked: 'This account is linked to a different sign-in method already.',
  SessionRequired: 'You need to sign in to continue.',
  Default: 'Sign-in did not complete. Please try again.',
};

export function heritageAuthErrorMessage(code: string): string | null {
  if (code in HERITAGE_AUTH_MESSAGES) {
    return HERITAGE_AUTH_MESSAGES[code as HeritageAuthErrorCode];
  }
  return null;
}

export function nextAuthErrorMessage(code: string): string | null {
  return NEXTAUTH_ERROR_MESSAGES[code] ?? null;
}

/** Map any `error` search param on `/auth/login` or `/auth/error` to UI copy */
export function describeAuthUrlError(code: string | null | undefined): string | null {
  if (!code?.trim()) return null;
  return (
    heritageAuthErrorMessage(code) ?? nextAuthErrorMessage(code) ?? NEXTAUTH_ERROR_MESSAGES.Default
  );
}

/** Session / JWT `error` field surfaced to the client */
/** Shown on `/auth/login` when `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are missing. */
export const missingGoogleOAuthConfigMessage =
  'Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for the Next.js app, then restart. See documentation/auth/AUTH.md.';

export function describeSessionAuthError(code: string): string {
  switch (code) {
    case 'RefreshAccessTokenError':
      return 'Your session could not be renewed. Please sign in again.';
    case 'AccessTokenExpiredError':
      return 'Your session expired. Please sign in again.';
    case 'IdentityInvalidError':
      return 'Your account could not be verified. Please sign in again.';
    case 'AuthTemporarilyUnavailable':
      return 'Sign-in services are temporarily unavailable. Retrying automatically.';
    default:
      return 'Your session is no longer valid. Please sign in again.';
  }
}
