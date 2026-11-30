import { API_URL } from "@/lib/config";

const CHAT_URL = `${API_URL}/api/v1/assistant/chat/`;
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
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(CHAT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: combined,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new AssistantError("Could not reach the assistant. Check your connection and try again.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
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
