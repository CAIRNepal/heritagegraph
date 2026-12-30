/** Runs the check off the main thread, so a large file does not freeze the form. */
import type { WorkerMessage, WorkerRequest } from "./types";
import { validateTurtle } from "./validate";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerMessage) => void;
};

scope.onmessage = async ({ data: { file, rules, shapes } }) => {
  try {
    scope.postMessage({ type: "stage", stage: "reading" });
    // An over-size file is refused from its size alone, without reading it.
    const bytes = new Uint8Array(await file.slice(0, rules.max_bytes + 1).arrayBuffer());
    const result = await validateTurtle(bytes, rules, shapes, (stage) =>
      scope.postMessage({ type: "stage", stage }),
    );
    scope.postMessage({ type: "result", result });
  } catch (error) {
    console.warn("Local dataset check could not run", error);
    scope.postMessage({ type: "result", result: { kind: "unavailable" } });
  }
};
