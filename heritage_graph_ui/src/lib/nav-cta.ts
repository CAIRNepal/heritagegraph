/**
 * The navbar's filled call-to-action, decided from the session state alone.
 *
 * It holds the slot the landing site's "Curator access" button holds there.
 * Inside the app that button would point at the page you are already on, so
 * it is given the app's own next step instead: signed out, sign in; signed in,
 * contribute — the one thing a curator comes here to do. The workspace is one
 * click away in the account menu beside it.
 *
 * While the session is still loading nothing is offered (a placeholder is
 * rendered), so the label never flashes the wrong way and a signed-in user
 * cannot click "Sign in".
 */
export type NavCta =
  | { action: 'sign-in'; labelKey: 'signIn' }
  | { action: 'pending' }
  | { action: 'contribute'; labelKey: 'contribute'; href: '/contribute' };

export function navCta(status: 'authenticated' | 'unauthenticated' | 'loading'): NavCta {
  if (status === 'loading') return { action: 'pending' };
  if (status === 'authenticated') {
    return { action: 'contribute', labelKey: 'contribute', href: '/contribute' };
  }
  return { action: 'sign-in', labelKey: 'signIn' };
}
