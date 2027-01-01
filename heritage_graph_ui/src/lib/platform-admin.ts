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
  reviewer_role: PlatformAdminRole | null;
}

export interface PlatformAdminRole {
  id: string;
  role: ReviewerRoleName;
  is_active: boolean;
  expertise_areas: string[];
  /** Name of whoever last gave this access; null when it was not recorded. */
  assigned_by: string | null;
  updated_at: string;
  /** Why the signed-in person may not lower or remove this role. */
  lock: "self" | "last_curator" | null;
}

export type Access = "review" | "duplicates" | "confidence" | "moderation" | "merge" | "roles";

/**
 * What each role adds to the one before it, as the API enforces it:
 * review, duplicates: IsCommunityReviewer, IsReviewerOrAdmin;
 * confidence: ReviewerRole.can_override_confidence;
 * moderation: the Moderators group (dataset_submissions, proposals, project merge);
 * merge, roles: IsExpertCurator.
 */
const ADDED_ACCESS: Record<ReviewerRoleName, readonly Access[]> = {
  community_reviewer: ["review", "duplicates"],
  domain_expert: ["confidence", "moderation"],
  expert_curator: ["merge", "roles"],
};

const roleRank = (role: ReviewerRoleName | null) => (role ? REVIEWER_ROLES.indexOf(role) : -1);

/** The access gained or lost by moving between two roles; null means no role. */
export function accessChange(
  from: ReviewerRoleName | null,
  to: ReviewerRoleName | null,
): { gains: Access[]; loses: Access[] } {
  const between = (low: ReviewerRoleName | null, high: ReviewerRoleName | null) =>
    REVIEWER_ROLES.slice(roleRank(low) + 1, roleRank(high) + 1).flatMap((role) => ADDED_ACCESS[role]);
  return { gains: between(from, to), loses: between(to, from) };
}

/** True when a locked role may not move to `next`: the API refuses anything lower. */
export function isLockedOut(role: PlatformAdminRole | null, next: ReviewerRoleName | null): boolean {
  return Boolean(role?.is_active && role.lock && roleRank(next) < roleRank(role.role));
}

const REVIEW_GROUPS = ["Reviewers", "Moderators"];

/** Groups that open curation pages on their own, whatever the reviewer role says. */
export function reviewGroups(user: Pick<PlatformAdminUser, "groups">): string[] {
  return user.groups.filter((name) => REVIEW_GROUPS.includes(name));
}

/** The record categories a reviewer's "My domain" queue can filter by. */
export const EXPERTISE_AREAS = [
  "monument",
  "artifact",
  "ritual",
  "festival",
  "tradition",
  "document",
  "other",
] as const;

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
