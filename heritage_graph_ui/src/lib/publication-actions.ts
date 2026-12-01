/**
 * Which visibility actions the review screen offers for a record.
 *
 * Policy lives on the server: it reports `blockers` (why the record cannot be
 * published yet) and enforces them again on every change. This module only turns
 * that report into buttons, so the screen never restates publication rules.
 */

export type Visibility = 'private' | 'restricted' | 'public';

/** The `publication` block of the review workspace payload. */
export interface PublicationInfo {
  visibility: Visibility;
  visibility_review_needed: boolean;
  /** True only when the record is actually served publicly right now. */
  is_public: boolean;
  /** Reasons the record cannot be published yet (empty = publishable). */
  blockers: string[];
  /** Audited endpoint that changes visibility (server-built path). */
  set_visibility_path: string;
}

export interface PublicationAction {
  target: Visibility;
  label: string;
  variant: 'default' | 'outline' | 'destructive';
  enabled: boolean;
  /** Why the action is disabled; empty when enabled. */
  blockedBy: string[];
}

/** Every visibility other than the current one, with its label and availability. */
export function publicationActions(info: PublicationInfo): PublicationAction[] {
  const actions: PublicationAction[] = [];

  // A legacy record the backfill made public is flagged for a sensitivity check;
  // a reviewer confirms it by re-saving the same visibility (clears the flag).
  if (info.visibility_review_needed && info.visibility === 'public') {
    actions.push({
      target: 'public',
      label: 'Confirm public',
      variant: 'outline',
      enabled: info.blockers.length === 0,
      blockedBy: info.blockers,
    });
  }

  if (info.visibility !== 'public') {
    actions.push({
      target: 'public',
      label: 'Publish',
      variant: 'default',
      enabled: info.blockers.length === 0,
      blockedBy: info.blockers,
    });
  }
  if (info.visibility !== 'restricted') {
    actions.push({
      target: 'restricted',
      label: info.visibility === 'public' ? 'Unpublish (restrict)' : 'Restrict',
      variant: 'outline',
      enabled: true,
      blockedBy: [],
    });
  }
  if (info.visibility !== 'private') {
    actions.push({
      target: 'private',
      label: info.visibility === 'public' ? 'Unpublish (make private)' : 'Make private',
      variant: info.visibility === 'public' ? 'destructive' : 'outline',
      enabled: true,
      blockedBy: [],
    });
  }
  return actions;
}

/** Short status line for the current state. */
export function publicationSummary(info: PublicationInfo): string {
  if (info.is_public) return 'Public: served on the public site, API and exports.';
  if (info.visibility === 'public') {
    return 'Marked public, but not served yet: ' + (info.blockers[0] ?? 'a publication rule applies.');
  }
  return info.visibility === 'restricted'
    ? 'Restricted: visible only to the owner and reviewers.'
    : 'Private: visible only to the owner and reviewers.';
}
