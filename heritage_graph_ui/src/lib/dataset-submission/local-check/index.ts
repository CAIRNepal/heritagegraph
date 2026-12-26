/**
 * Start a check of a chosen file. The validator and its libraries live in the
 * worker's chunk, so nothing extra loads until a file is chosen.
 */
import { dataApiPath } from "@/lib/api-paths";

import type { CheckStage, LocalCheckResult, UploadRules, WorkerMessage, WorkerRequest } from "./types";

export type { CheckStage, FileProblem, LocalCheckResult } from "./types";

/** Past this the check is abandoned and the server's check is relied on. */
const CHECK_TIMEOUT_MS = 10 * 60 * 1000;

const UNAVAILABLE: LocalCheckResult = { kind: "unavailable" };

async function fetchInputs(signal: AbortSignal): Promise<{ rules: UploadRules; shapes: string }> {
  const base = dataApiPath("dataset-submissions");
  const [rules, shapes] = await Promise.all(
    ["rules", "shapes"].map(async (name) => {
      const res = await fetch(`${base}/${name}/`, { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    }),
  );
  const parsed = JSON.parse(rules) as UploadRules;
  if (!parsed.resource_ns || !parsed.max_bytes || !parsed.max_triples) throw new Error("Unexpected rules");
  return { rules: { ...parsed, accepted_namespaces: parsed.accepted_namespaces ?? [] }, shapes };
}

export function startLocalCheck(
  file: File,
  onStage: (stage: CheckStage) => void,
): { result: Promise<LocalCheckResult>; cancel: () => void } {
  const controller = new AbortController();
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  };

  const run = async (): Promise<LocalCheckResult> => {
    if (typeof Worker === "undefined") return UNAVAILABLE;
    const inputs = await fetchInputs(controller.signal);
    if (controller.signal.aborted) return UNAVAILABLE;
    return new Promise<LocalCheckResult>((resolve) => {
      worker = new Worker(new URL("./validate.worker.ts", import.meta.url));
      const finish = (result: LocalCheckResult) => {
        stop();
        resolve(result);
      };
      worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        if (data.type === "stage") onStage(data.stage);
        else finish(data.result);
      };
      worker.onerror = () => finish(UNAVAILABLE);
      timer = setTimeout(() => finish(UNAVAILABLE), CHECK_TIMEOUT_MS);
      worker.postMessage({ file, ...inputs } satisfies WorkerRequest);
    });
  };

  return {
    result: run().catch(() => UNAVAILABLE),
    cancel: () => {
      controller.abort();
      stop();
    },
  };
}
