"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { approveSubmission, retryImport } from "@/lib/dataset-submission/api";
import { moderationErrorKey, stopsBulkRun } from "@/lib/dataset-submission/moderation";
import type { ModerationQueueItem } from "@/lib/dataset-submission/types";

export interface BulkProgress {
  /** 1-based position of the dataset being approved. */
  current: number;
  total: number;
  title: string;
  stopping: boolean;
}

export interface BulkFailure {
  item: ModerationQueueItem;
  /** Message key under `datasetModeration`. */
  messageKey: ReturnType<typeof moderationErrorKey> | "bulk.importFailed";
}

export interface BulkResult {
  published: number;
  queued: number;
  failures: BulkFailure[];
  /** Not tried, because the run was stopped. */
  skipped: ModerationQueueItem[];
}

/**
 * Approve (or retry the import of) several submissions, one request at a time:
 * a small file is imported inside its request, so parallel requests would only
 * compete for the server. Each one passes the same API checks as a single approval.
 */
export function useBulkApprove(accessToken: string | undefined) {
  const [progress, setProgress] = useState<BulkProgress | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  // The session can renew its token during a long run.
  const tokenRef = useRef(accessToken);
  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  // Leaving the page ends the run after the request in flight.
  useEffect(() => {
    stopRef.current = false;
    return () => {
      stopRef.current = true;
    };
  }, []);

  const running = progress !== null;
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const run = useCallback(async (items: ModerationQueueItem[]): Promise<BulkResult | null> => {
    if (runningRef.current || items.length === 0) return null;
    runningRef.current = true;
    stopRef.current = false;
    setResult(null);
    const out: BulkResult = { published: 0, queued: 0, failures: [], skipped: [] };
    for (const [i, item] of items.entries()) {
      if (stopRef.current) {
        out.skipped = items.slice(i);
        break;
      }
      setProgress({ current: i + 1, total: items.length, title: item.title, stopping: false });
      const token = tokenRef.current ?? "";
      const answer =
        item.status === "IMPORT_FAILED"
          ? await retryImport(token, item.id)
          : await approveSubmission(token, item.id, Boolean(item.needs_acknowledgement));
      if (answer.kind !== "ok") {
        out.failures.push({ item, messageKey: moderationErrorKey(answer) });
        if (stopsBulkRun(answer)) {
          out.skipped = items.slice(i + 1);
          break;
        }
      } else if (answer.submission.status === "IMPORT_FAILED") {
        // HTTP 200: the approval was accepted, the import was not.
        out.failures.push({ item: { ...item, status: "IMPORT_FAILED" }, messageKey: "bulk.importFailed" });
      } else if (answer.submission.status === "IMPORTED") {
        out.published += 1;
      } else {
        out.queued += 1;
      }
    }
    runningRef.current = false;
    setProgress(null);
    setResult(out);
    return out;
  }, []);

  const stop = useCallback(() => {
    stopRef.current = true;
    setProgress((p) => (p ? { ...p, stopping: true } : p));
  }, []);
  const dismiss = useCallback(() => setResult(null), []);

  return { progress, result, run, stop, dismiss };
}
