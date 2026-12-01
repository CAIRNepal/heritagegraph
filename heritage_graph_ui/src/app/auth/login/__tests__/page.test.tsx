import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

vi.mock('../page-client', () => ({ default: () => null }));

import LoginRedirectPage from '../page';

/** The server page renders <Suspense><Client .../></Suspense>; return the client's props. */
function clientProps(): Record<string, unknown> {
  const suspense = LoginRedirectPage() as ReactElement<{ children: ReactElement }>;
  return suspense.props.children.props as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('login page dev identities', () => {
  it('passes no identities when dev auth is disabled', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', 'true');
    const props = clientProps();
    expect(props.devAuthEnabled).toBe(false);
    expect(props.devIdentities).toEqual([]);
  });

  it('passes no identities when the flag is unset', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', undefined);
    expect(clientProps().devIdentities).toEqual([]);
  });

  it('passes the fixed identities when dev auth is enabled', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_DEV_AUTH', 'true');
    const props = clientProps();
    expect(props.devAuthEnabled).toBe(true);
    expect((props.devIdentities as { role: string }[]).map((i) => i.role)).toEqual([
      'admin',
      'curator',
      'researcher',
    ]);
  });
});
