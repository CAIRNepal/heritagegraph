import { signOut } from 'next-auth/react';

/**
 * The public site's origin (NEXT_PUBLIC_LANDING_URL, baked in at build time),
 * or null when it is unset or not an http(s) URL.
 */
export function landingUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_LANDING_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Sign out and leave for the public site. NextAuth replaces a `callbackUrl` on
 * another origin with the app's own, so the session ends first and the browser
 * then navigates. Without a configured public site, stay on this app's home.
 */
export async function signOutToLanding(): Promise<void> {
  const target = landingUrl();
  if (!target) {
    await signOut({ callbackUrl: '/' });
    return;
  }
  await signOut({ redirect: false });
  window.location.assign(target);
}
