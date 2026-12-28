/** Shapes and helpers for the user directory at /platform-admin/users. */

export type ReviewerRoleName = "community_reviewer" | "domain_expert" | "expert_curator";

export const REVIEWER_ROLES: readonly ReviewerRoleName[] = [
  "community_reviewer",
  "domain_expert",
  "expert_curator",
];

/** Keys in the `platformAdmin` messages. */
export const ROLE_LABEL_KEY = {
  community_reviewer: "roleCommunity",
  domain_expert: "roleDomain",
  expert_curator: "roleCurator",
} as const satisfies Record<ReviewerRoleName, string>;

export interface PlatformAdminUser {
  id: string;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  date_joined: string;
  groups: string[];
  reviewer_role: { id: string; role: ReviewerRoleName; is_active: boolean } | null;
}

export function displayName(user: Pick<PlatformAdminUser, "first_name" | "last_name" | "username">): string {
  return `${user.first_name} ${user.last_name}`.trim() || user.username;
}

export function initials(name: string): string {
  const words = name.split(/[\s._-]+/).filter((word) => /^\p{L}/u.test(word));
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => Array.from(word)[0]).join("").toUpperCase() || "?";
}

/** "asha@example.org" becomes "a•••@example.org": enough to recognise, not to copy. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${Array.from(email)[0]}•••${email.slice(at)}`;
}
