import { useEffect, useState } from "react";

import { startLocalCheck, type CheckStage, type LocalCheckResult } from "./index";

export type LocalCheckState = { kind: "idle" } | { kind: "checking"; stage: CheckStage } | LocalCheckResult;

/** The state of the check of `file`; choosing another file cancels the earlier one. */
export function useLocalCheck(file: File | null): LocalCheckState {
  const [latest, setLatest] = useState<{ file: File; state: LocalCheckState } | null>(null);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    const report = (state: LocalCheckState) => {
      if (!cancelled) setLatest({ file, state });
    };
    const check = startLocalCheck(file, (stage) => report({ kind: "checking", stage }));
    void check.result.then(report);
    return () => {
      cancelled = true;
      check.cancel();
    };
  }, [file]);

  if (!file) return { kind: "idle" };
  // Never show one file's result for another.
  return latest?.file === file ? latest.state : { kind: "checking", stage: "reading" };
}
