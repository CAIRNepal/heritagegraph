/**
 * The public navbar's call-to-action, decided from the session state alone.
 *
 * Signed in, the visitor is offered their workspace; signed out, sign in. While
 * the session is still loading nothing is offered (a placeholder is rendered),
 * so the label never flashes the wrong way and a signed-in user cannot click
 * "Sign in".
 */
export type NavCta =
  | { action: 'sign-in'; labelKey: 'signIn' }
  | { action: 'pending' }
  | { action: 'dashboard'; labelKey: 'goToDashboard'; href: '/dashboard' };

export function navCta(status: 'authenticated' | 'unauthenticated' | 'loading'): NavCta {
  if (status === 'loading') return { action: 'pending' };
  if (status === 'authenticated') {
    return { action: 'dashboard', labelKey: 'goToDashboard', href: '/dashboard' };
  }
  return { action: 'sign-in', labelKey: 'signIn' };
}
