/**
 * Fixed mock identities for development-only sign-in.
 *
 * These emails are only meaningful because the backend `seed_dev_users`
 * command (apps/heritage_data/dev_identities.py) gives them their roles; the
 * frontend never grants privileges. Import this module only from server code
 * that first checks `isDevAuthEnabled()` and passes the list down as props.
 */
export type DevRole = 'admin' | 'curator' | 'researcher';

export interface DevIdentity {
  email: string;
  role: DevRole;
  label: string;
}

export const DEV_IDENTITIES: readonly DevIdentity[] = [
  { email: 'developer@localhost', role: 'admin', label: 'Admin' },
  { email: 'curator@localhost', role: 'curator', label: 'Curator' },
  { email: 'researcher@localhost', role: 'researcher', label: 'Researcher' },
];
