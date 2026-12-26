import { apiUrl } from "@/lib/api-client";
import { byokChat, type ByokMessage } from "@/lib/llm/byok-client";
import type { ByokConfig } from "@/lib/llm/byok-store";

import { parseTrailers, resolveRoute, resolveStoryOffer } from "./assistant-reply";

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

/** The model suggests a guided story; the visitor decides whether to start it. */
export type StoryOfferAction = {
  type: "story_offer";
  story_id: string;
  title: string;
  steps: number;
};

export type AssistantAction = NavigateAction | StoryOfferAction;

/** Where the visitor is in a guided story. The server checks both fields. */
export type StoryPosition = { id: string; step: number };

/** What the server says about the step it just told. */
export type StoryInfo = {
  id: string;
  step: number;
  of: number;
  title: string;
  step_title: string;
};

export type StorySummary = {
  id: string;
  title: string;
  summary: string;
  steps: { title: string; label: string }[];
};

export type AssistantReply = {
  content: string;
  /** Only action types this client knows; others are ignored. */
  actions: AssistantAction[];
  sources: SourceAttribution[];
  remaining: number | null;
  story: StoryInfo | null;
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
  story?: StoryPosition;
  accessToken?: string | null;
  context?: { path?: string; surface?: "public" | "dashboard" };
  signal?: AbortSignal;
  timeoutMs?: number;
};

export async function postAssistantChat({
  message,
  story,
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
          body: JSON.stringify({
            message,
            ...(context ? { context } : {}),
            ...(story ? { story } : {}),
          }),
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

/** Messages of the visitor's own transcript sent to their model; matches the server's MAX_HISTORY. */
const BYOK_HISTORY = 12;

type ByokPostArgs = PostArgs & {
  config: ByokConfig;
  /** The conversation so far, oldest first, without the new message. */
  history: ByokMessage[];
};

/**
 * One turn on the visitor's own model (bring your own key). The server checks
 * the session and limits, retrieves published records and returns the prompt
 * with the routes and stories a reply may name; the browser then calls the
 * visitor's provider, so the key never reaches HeritageGraph.
 */
export async function postByokAssistantChat({
  message,
  story,
  accessToken,
  context,
  history,
  config,
  signal: outer,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: ByokPostArgs): Promise<AssistantReply> {
  const { signal, done } = withTimeout(outer, timeoutMs);
  let body: Body | null = null;
  try {
    for (let attempt = 0; attempt < 2 && !body; attempt++) {
      const token = await ensureSession(accessToken, signal);
      const res = await send(
        "/context/",
        {
          method: "POST",
          headers: { ...authHeaders(accessToken), [SESSION_HEADER]: token },
          body: JSON.stringify({
            message,
            ...(context ? { context } : {}),
            ...(story ? { story } : {}),
          }),
        },
        signal,
      );
      if (res.status === 401 && res.body.code === "session_required" && attempt === 0) {
        sessionToken = null;
        continue;
      }
      if (res.status !== 200) throw toError(res.status, res.body);
      body = res.body;
    }
  } finally {
    done();
  }
  if (!body) throw new AssistantError("unavailable");

  const session = body.session as { remaining?: number } | undefined;
  const base = {
    sources: Array.isArray(body.sources) ? (body.sources as SourceAttribution[]) : [],
    remaining: typeof session?.remaining === "number" ? session.remaining : null,
    story: parseStoryInfo(body.story),
  };
  const fixedActions = (Array.isArray(body.actions) ? body.actions : []).filter(isKnownAction);
  if (typeof body.notice === "string" && body.notice) {
    return { ...base, content: body.notice, actions: fixedActions };
  }
  if (typeof body.system !== "string" || !body.system) throw new AssistantError("unavailable");

  const raw = await byokChat({
    config,
    system: body.system,
    messages: [...history.slice(-BYOK_HISTORY), { role: "user", content: message }],
    maxTokens: 1200,
    temperature: 0.25,
    signal: outer,
  });
  const { text, route, story: storyId } = parseTrailers(raw);
  if (base.story) {
    // A story step's page comes from the step, never from the model.
    return { ...base, content: text || "No response.", actions: fixedActions };
  }
  const routes = isRecord(body.routes) ? (body.routes as Record<string, NavigateAction>) : {};
  const stories = isRecord(body.stories) ? (body.stories as Record<string, StoryOfferAction>) : {};
  const actions: AssistantAction[] = [];
  const nav = resolveRoute(route, routes);
  if (nav && isKnownAction(nav)) actions.push(nav);
  const offer = resolveStoryOffer(storyId, stories);
  if (offer && isKnownAction(offer)) actions.push(offer);
  return { ...base, content: text || "No response.", actions };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function parseReply(body: Body): AssistantReply {
  const message = body.message as { content?: string } | undefined;
  const actions = Array.isArray(body.actions) ? body.actions : [];
  const session = body.session as { remaining?: number } | undefined;
  return {
    content: message?.content?.trim() ?? "",
    actions: actions.filter(isKnownAction),
    sources: Array.isArray(body.sources) ? (body.sources as SourceAttribution[]) : [],
    remaining: typeof session?.remaining === "number" ? session.remaining : null,
    story: parseStoryInfo(body.story),
  };
}

const STORY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isKnownAction(a: unknown): a is AssistantAction {
  if (!a || typeof a !== "object") return false;
  const x = a as Record<string, unknown>;
  if (x.type === "navigate") {
    return typeof x.path === "string" && x.path.startsWith("/") && !x.path.startsWith("//");
  }
  if (x.type === "story_offer") {
    return typeof x.story_id === "string" && STORY_ID.test(x.story_id) && typeof x.title === "string";
  }
  return false; // unknown types are ignored so older clients keep working
}

function parseStoryInfo(raw: unknown): StoryInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== "string" ||
    typeof s.title !== "string" ||
    typeof s.step_title !== "string" ||
    typeof s.step !== "number" ||
    typeof s.of !== "number"
  ) {
    return null;
  }
  return { id: s.id, step: s.step, of: s.of, title: s.title, step_title: s.step_title };
}

/** The curated stories a visitor can start; empty when the list cannot be loaded. */
export async function fetchStories(outer?: AbortSignal): Promise<StorySummary[]> {
  const { signal, done } = withTimeout(outer, 8_000);
  try {
    const { status, body } = await send("/stories/", { method: "GET" }, signal);
    if (status !== 200 || !Array.isArray(body.stories)) return [];
    return (body.stories as StorySummary[]).filter(
      (s) => typeof s?.id === "string" && STORY_ID.test(s.id) && Array.isArray(s.steps) && s.steps.length > 0,
    );
  } catch {
    return [];
  } finally {
    done();
  }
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
