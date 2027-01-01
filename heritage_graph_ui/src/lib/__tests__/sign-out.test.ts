import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signOut = vi.hoisted(() => vi.fn());
vi.mock('next-auth/react', () => ({ signOut }));

import { landingUrl, signOutToLanding } from '../sign-out';

const assign = vi.fn();

beforeEach(() => {
  signOut.mockReset().mockResolvedValue(undefined);
  assign.mockReset();
  vi.stubGlobal('window', { location: { assign } });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('signOutToLanding', () => {
  it('ends the session before leaving for the public site', async () => {
    vi.stubEnv('NEXT_PUBLIC_LANDING_URL', ' https://public.example ');
    signOut.mockImplementation(async () => {
      expect(assign).not.toHaveBeenCalled();
    });
    await signOutToLanding();
    expect(signOut).toHaveBeenCalledWith({ redirect: false });
    expect(assign).toHaveBeenCalledWith('https://public.example/');
  });

  it('stays on the app when no public site is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_LANDING_URL', '');
    await signOutToLanding();
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('does not leave when signing out fails', async () => {
    vi.stubEnv('NEXT_PUBLIC_LANDING_URL', 'https://public.example');
    signOut.mockRejectedValue(new Error('offline'));
    await expect(signOutToLanding()).rejects.toThrow('offline');
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(['javascript:alert(1)', 'public.example'])('ignores the unusable address %s', (value) => {
    vi.stubEnv('NEXT_PUBLIC_LANDING_URL', value);
    expect(landingUrl()).toBeNull();
  });
});
