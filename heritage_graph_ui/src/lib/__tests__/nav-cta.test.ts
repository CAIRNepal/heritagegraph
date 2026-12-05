import { describe, expect, it } from 'vitest';

import { navCta } from '@/lib/nav-cta';

describe('navCta', () => {
  it('offers sign in to a signed-out visitor', () => {
    expect(navCta('unauthenticated')).toEqual({ action: 'sign-in', labelKey: 'signIn' });
  });

  it('offers a signed-in curator the way to contribute', () => {
    expect(navCta('authenticated')).toEqual({
      action: 'contribute',
      labelKey: 'contribute',
      href: '/contribute',
    });
  });

  it('offers nothing clickable while the session is loading', () => {
    expect(navCta('loading')).toEqual({ action: 'pending' });
  });
});
