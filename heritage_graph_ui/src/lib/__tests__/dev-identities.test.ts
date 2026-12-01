import { afterEach, describe, expect, it, vi } from 'vitest';

import { isDevAuthEnabled } from '@/lib/auth';
import { DEV_IDENTITIES } from '@/lib/dev-identities';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isDevAuthEnabled', () => {
  it('is true only in development with the flag set', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', 'true');
    expect(isDevAuthEnabled()).toBe(true);
  });

  it.each(['production', 'test'])('is false when NODE_ENV is %s', (env) => {
    vi.stubEnv('NODE_ENV', env);
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', 'true');
    expect(isDevAuthEnabled()).toBe(false);
  });

  it.each(['', 'false', '0'])('is false when the flag is %j', (flag) => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', flag);
    expect(isDevAuthEnabled()).toBe(false);
  });

  it('is false when the flag is unset', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', undefined);
    expect(isDevAuthEnabled()).toBe(false);
  });
});

describe('DEV_IDENTITIES', () => {
  it('lists exactly admin, curator and researcher', () => {
    expect(DEV_IDENTITIES.map((i) => i.role)).toEqual(['admin', 'curator', 'researcher']);
  });

  it('uses fixed localhost emails matching the backend seed', () => {
    expect(DEV_IDENTITIES.map((i) => i.email)).toEqual([
      'developer@localhost',
      'curator@localhost',
      'researcher@localhost',
    ]);
  });
});
