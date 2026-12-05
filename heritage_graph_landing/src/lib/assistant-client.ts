import { PUBLIC_API_URL } from "@/lib/config";

const CHAT_URL = `${PUBLIC_API_URL}/api/v1/assistant/chat/`;
const TIMEOUT_MS = 60_000;

export const CHAT_MAX_USER_CHARS = 4000;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantSource {
  id: string;
  type: string;
  title: string;
  excerpt?: string;
}

export interface AssistantReply {
  content: string;
  sources: AssistantSource[];
}

/** Thrown with a message that is safe to show the visitor. */
export class AssistantError extends Error {}

export async function askAssistant(
  messages: ChatTurn[],
  signal?: AbortSignal,
): Promise<AssistantReply> {
  // AbortSignal.any / .timeout are missing on older browsers (Safari < 17.4),
  // so combine the caller's signal and the timeout by hand.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", onCallerAbort, { once: true });
  const cleanup = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  };
  let res: Response;
  try {
    res = await fetch(CHAT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: controller.signal,
    });
  } catch (err) {
    cleanup();
    if (signal?.aborted) throw err;
    throw new AssistantError("Could not reach the assistant. Check your connection and try again.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  } finally {
    cleanup();
  }
  const data = (body ?? {}) as {
    detail?: string;
    message?: { content?: string };
    sources?: AssistantSource[];
  };
  if (!res.ok) {
    throw new AssistantError(
      typeof data.detail === "string" && res.status !== 400
        ? data.detail
        : "The assistant could not process that message. Please try again.",
    );
  }
  const content = data.message?.content;
  if (!content) throw new AssistantError("The assistant returned an empty reply. Please try again.");
  return { content, sources: Array.isArray(data.sources) ? data.sources : [] };
}
