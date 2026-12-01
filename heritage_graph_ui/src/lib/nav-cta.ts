/**
 * The public navbar's call-to-action, decided from the session state alone.
 *
 * Signed in, the visitor is offered their workspace; otherwise (including while
 * the session is still loading, so the label never flashes the wrong way) the
 * bar offers sign in.
 */
export type NavCta =
  | { action: 'sign-in'; labelKey: 'signIn' }
  | { action: 'dashboard'; labelKey: 'goToDashboard'; href: '/dashboard' };

export function navCta(status: 'authenticated' | 'unauthenticated' | 'loading'): NavCta {
  if (status === 'authenticated') {
    return { action: 'dashboard', labelKey: 'goToDashboard', href: '/dashboard' };
  }
  return { action: 'sign-in', labelKey: 'signIn' };
}
