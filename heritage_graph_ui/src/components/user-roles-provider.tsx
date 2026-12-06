'use client';

import type { ReactNode } from 'react';

import { UserRolesContext, useUserRolesProvider } from '@/hooks/use-user-roles';

interface UserRolesProviderProps {
  children: ReactNode;
}

/**
 * Loads the signed-in user's roles once and shares them with every page below.
 *
 * `useUserRoles()` reads a context whose default says "still loading". A page
 * rendered outside a provider therefore waited for roles that were never going
 * to load: the dataset moderation page sat on "Checking your access…" forever,
 * and the project page never showed reviewer actions.
 */
export function UserRolesProvider({ children }: UserRolesProviderProps) {
  const roles = useUserRolesProvider();
  return <UserRolesContext.Provider value={roles}>{children}</UserRolesContext.Provider>;
}
