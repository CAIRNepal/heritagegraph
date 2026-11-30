/**
 * Decide what to do with the Django identity cached in the JWT after
 * re-reading the Django profile.
 */

export interface CachedIdentity {
  id?: string;
  groups?: string[];
  isStaff?: boolean;
}

export type FreshIdentity =
  | { kind: 'ok'; id?: string; groups: string[]; isStaff: boolean }
  | { kind: 'unauthenticated' }
  | { kind: 'unavailable' };

export type IdentityDecision =
  | { action: 'keep' }
  | { action: 'update'; identity: { id?: string; groups: string[]; isStaff: boolean } }
  | { action: 'relogin' };

function sameGroups(a: string[] = [], b: string[] = []): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((g, i) => g === sb[i]);
}

export function decideIdentityRefresh(
  cached: CachedIdentity,
  fresh: FreshIdentity,
): IdentityDecision {
  // Backend down: never drop the session over a failed re-check.
  if (fresh.kind === 'unavailable') return { action: 'keep' };
  // Google token still valid but Django does not know the user (e.g. DB reset).
  if (fresh.kind === 'unauthenticated') return { action: 'relogin' };

  const id = fresh.id ?? cached.id;
  const changed =
    id !== cached.id ||
    fresh.isStaff !== (cached.isStaff ?? false) ||
    !sameGroups(cached.groups, fresh.groups);

  return changed
    ? { action: 'update', identity: { id, groups: fresh.groups, isStaff: fresh.isStaff } }
    : { action: 'keep' };
}
