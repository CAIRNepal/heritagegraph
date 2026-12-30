import type { ModerationActionResult, ModerationQueueItem } from "./types";

type FailedAction = Extract<ModerationActionResult, { kind: "error" | "network_error" }>;

/** Message key under `datasetModeration` for a refused or failed moderator action. */
export function moderationErrorKey(result: FailedAction) {
  if (result.kind === "network_error") return "networkError";
  if (result.status === 401) return "sessionExpired";
  if (result.status === 403) {
    return result.code === "self_approval" || /own submission/i.test(result.message) ? "selfApproval" : "forbidden";
  }
  if (result.status === 409) return result.code === "sensitive_blocked" ? "sensitiveBlocked" : "conflict";
  if (result.status === 429) return "tooManyRequests";
  if (result.code === "existing_subjects_unacknowledged") return "existingUnacknowledged";
  return "actionError";
}

/** True when every later request would fail the same way, so a bulk run should stop. */
export function stopsBulkRun(result: FailedAction): boolean {
  return result.kind === "network_error" || result.status === 401 || result.status === 429;
}

export type ApprovalBlock = "blockedOwn" | "blockedSensitive" | "blockedImporting";

/** Why this moderator cannot approve a queue row, or null. The API enforces the same rules. */
export function approvalBlock(item: ModerationQueueItem): ApprovalBlock | null {
  if (item.status !== "PENDING_REVIEW" && item.status !== "IMPORT_FAILED") return "blockedImporting";
  if (item.is_own) return "blockedOwn";
  if (item.contains_sensitive) return "blockedSensitive";
  return null;
}
