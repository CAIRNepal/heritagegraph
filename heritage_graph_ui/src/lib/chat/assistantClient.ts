import { apiUrl } from "@/lib/api-client";

const BASE = "/api/v1/assistant";
const SESSION_HEADER = "X-HG-Chat-Session";
const DEFAULT_TIMEOUT_MS = 60_000;

/** Mirrors the server limit in apps/assistant/serializers.py. */
export const CHAT_MAX_USER_CHARS = 1000;

export type SourceAttribution = {
  id: string;
  type: string;
  title: string;
  excerpt?: string;
};

export type NavigateAction = {
  type: "navigate";
  route_id: string;
  path: string;
  label: string;
};

export type AssistantReply = {
  content: string;
  /** Only action types this client knows; others are ignored. */
  actions: NavigateAction[];
  sources: SourceAttribution[];
  remaining: number | null;
};

export type AssistantErrorCode =
  | "off"
  | "captcha_required"
  | "session_limit"
  | "busy"
  | "invalid"
  | "network"
  | "unavailable";

/** Carries a code the panel maps to a translated message. */
export class AssistantError extends Error {
  readonly code: AssistantErrorCode;
  readonly detail: string | null;

  constructor(code: AssistantErrorCode, detail: string | null = null) {
    super(code);
    this.name = "AssistantError";
    this.code = code;
    this.detail = detail;
  }
}

// The session lives in memory only, so a reload starts a fresh conversation,
// matching the message list (which is not persisted either).
let sessionToken: string | null = null;

export function resetAssistantSession(): void {
  sessionToken = null;
}

type Body = { code?: string; detail?: unknown; session?: string } & Record<string, unknown>;

function authHeaders(accessToken?: string | null): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (accessToken) h.Authorization = `Bearer ${accessToken}`;
  return h;
}

async function send(
  path: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<{ status: number; body: Body }> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`${BASE}${path}`), { ...init, signal });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new AssistantError("network");
  }
  let body: Body = {};
  try {
    body = (await res.json()) as Body;
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, body };
}

function toError(status: number, body: Body): AssistantError {
  const detail = typeof body.detail === "string" ? body.detail : null;
  if (status === 428 || body.code === "captcha_required") return new AssistantError("captcha_required");
  if (status === 503) return new AssistantError("off", detail);
  if (status === 429) {
    return new AssistantError(body.code === "assistant_busy" ? "busy" : "session_limit", detail);
  }
  if (status === 400 || status === 413 || status === 415) return new AssistantError("invalid");
  return new AssistantError("unavailable");
}

async function ensureSession(accessToken: string | null | undefined, signal: AbortSignal): Promise<string> {
  if (sessionToken) return sessionToken;
  const { status, body } = await send(
    "/session/",
    { method: "POST", headers: authHeaders(accessToken), body: "{}" },
    signal,
  );
  if (status !== 201 || typeof body.session !== "string") throw toError(status, body);
  sessionToken = body.session;
  return sessionToken;
}

function withTimeout(outer: AbortSignal | undefined, ms: number) {
  const inner = new AbortController();
  const timer = setTimeout(() => inner.abort(), ms);
  const onAbort = () => inner.abort();
  if (outer?.aborted) inner.abort();
  else outer?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: inner.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

type PostArgs = {
  message: string;
  accessToken?: string | null;
  context?: { path?: string; surface?: "public" | "dashboard" };
  signal?: AbortSignal;
  timeoutMs?: number;
};

export async function postAssistantChat({
  message,
  accessToken,
  context,
  signal: outer,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: PostArgs): Promise<AssistantReply> {
  const { signal, done } = withTimeout(outer, timeoutMs);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await ensureSession(accessToken, signal);
      const { status, body } = await send(
        "/chat/",
        {
          method: "POST",
          headers: { ...authHeaders(accessToken), [SESSION_HEADER]: token },
          body: JSON.stringify(context ? { message, context } : { message }),
        },
        signal,
      );
      if (status === 401 && body.code === "session_required" && attempt === 0) {
        sessionToken = null; // expired on the server: start over once
        continue;
      }
      if (status !== 200) throw toError(status, body);
      return parseReply(body);
    }
    throw new AssistantError("unavailable");
  } finally {
    done();
  }
}

function parseReply(body: Body): AssistantReply {
  const message = body.message as { content?: string } | undefined;
  const actions = Array.isArray(body.actions) ? body.actions : [];
  const session = body.session as { remaining?: number } | undefined;
  return {
    content: message?.content?.trim() ?? "",
    actions: actions.filter(
      (a): a is NavigateAction =>
        !!a &&
        a.type === "navigate" &&
        typeof a.path === "string" &&
        a.path.startsWith("/") &&
        !a.path.startsWith("//"),
    ),
    sources: Array.isArray(body.sources) ? (body.sources as SourceAttribution[]) : [],
    remaining: typeof session?.remaining === "number" ? session.remaining : null,
  };
}

/** Passes the Turnstile token to the server; true when the check passed. */
export async function verifyAssistantCaptcha(
  token: string,
  accessToken?: string | null,
  outer?: AbortSignal,
): Promise<boolean> {
  const { signal, done } = withTimeout(outer, 20_000);
  try {
    const session = await ensureSession(accessToken, signal);
    const { status } = await send(
      "/session/verify/",
      {
        method: "POST",
        headers: { ...authHeaders(accessToken), [SESSION_HEADER]: session },
        body: JSON.stringify({ token }),
      },
      signal,
    );
    return status === 200;
  } finally {
    done();
  }
}

/** Whether the assistant is on for this caller; fails open so a blip does not hide it. */
export async function getAssistantStatus(
  accessToken?: string | null,
  outer?: AbortSignal,
): Promise<{ enabled: boolean; message: string }> {
  const { signal, done } = withTimeout(outer, 8_000);
  try {
    const { status, body } = await send("/status/", { method: "GET", headers: authHeaders(accessToken) }, signal);
    if (status !== 200) return { enabled: true, message: "" };
    return { enabled: body.enabled !== false, message: typeof body.message === "string" ? body.message : "" };
  } catch {
    return { enabled: true, message: "" };
  } finally {
    done();
  }
}
