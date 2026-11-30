import { describe, expect, it } from 'vitest';

import { decideIdentityRefresh } from '../identity-refresh';

const cached = { id: 'u1', groups: ['Reviewers'], isStaff: false };

describe('decideIdentityRefresh', () => {
  it('leaves an unchanged identity alone (group order ignored)', () => {
    expect(
      decideIdentityRefresh(
        { id: 'u1', groups: ['A', 'B'], isStaff: false },
        { kind: 'ok', id: 'u1', groups: ['B', 'A'], isStaff: false },
      ),
    ).toEqual({ action: 'keep' });
  });

  it('updates when the id changed after a DB reset', () => {
    expect(
      decideIdentityRefresh(cached, { kind: 'ok', id: 'u2', groups: ['Reviewers'], isStaff: false }),
    ).toEqual({ action: 'update', identity: { id: 'u2', groups: ['Reviewers'], isStaff: false } });
  });

  it('updates when groups changed', () => {
    expect(
      decideIdentityRefresh(cached, { kind: 'ok', id: 'u1', groups: [], isStaff: false }),
    ).toEqual({ action: 'update', identity: { id: 'u1', groups: [], isStaff: false } });
  });

  it('updates when isStaff changed', () => {
    expect(
      decideIdentityRefresh(cached, {
        kind: 'ok',
        id: 'u1',
        groups: ['Reviewers'],
        isStaff: true,
      }).action,
    ).toBe('update');
  });

  it('keeps the cached id when the fresh profile has none', () => {
    expect(
      decideIdentityRefresh(cached, { kind: 'ok', groups: ['Reviewers'], isStaff: false }),
    ).toEqual({ action: 'keep' });
  });

  it('keeps the cached identity when the backend is unavailable', () => {
    expect(decideIdentityRefresh(cached, { kind: 'unavailable' })).toEqual({ action: 'keep' });
  });

  it('requires re-login when Django returns 401', () => {
    expect(decideIdentityRefresh(cached, { kind: 'unauthenticated' })).toEqual({
      action: 'relogin',
    });
  });
});
