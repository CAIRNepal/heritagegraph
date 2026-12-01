import { describe, expect, it } from 'vitest';

import { navCta } from '@/lib/nav-cta';

describe('navCta', () => {
  it('offers sign in to a signed-out visitor', () => {
    expect(navCta('unauthenticated')).toEqual({ action: 'sign-in', labelKey: 'signIn' });
  });

  it('offers the dashboard to a signed-in user', () => {
    expect(navCta('authenticated')).toEqual({
      action: 'dashboard',
      labelKey: 'goToDashboard',
      href: '/dashboard',
    });
  });

  it('does not flash the dashboard CTA while the session is loading', () => {
    expect(navCta('loading').action).toBe('sign-in');
  });
});
