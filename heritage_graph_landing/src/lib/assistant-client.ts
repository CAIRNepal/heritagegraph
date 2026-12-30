import { PUBLIC_API_URL } from "@/lib/config";
import { parseTrailers, resolveRoute, resolveStoryOffer } from "./chat/assistant-reply";
import { byokChat, type ByokMessage } from "./chat/byok-client";
import type { ByokConfig } from "./chat/byok-store";

const BASE = `${PUBLIC_API_URL}/api/v1/assistant`;
const SESSION_HEADER = "X-HG-Chat-Session";
const TIMEOUT_MS = 60_000;

/** Mirrors the server limit in apps/assistant/serializers.py. */
export const CHAT_MAX_USER_CHARS = 1000;

export interface AssistantSource {
  id: string;
  type: string;
  title: string;
  excerpt?: string;
}

/** A page the assistant suggests. The visitor chooses whether to open it. */
export interface NavigateAction {
  type: "navigate";
  route_id: string;
  path: string;
  label: string;
}

/** An element on the current page the assistant can point at. */
export interface HighlightAction {
  type: "highlight";
  anchor_id: string;
  label: string;
}

/** A guided story the assistant offers; nothing starts until the visitor chooses. */
export interface StoryOfferAction {
  type: "story_offer";
  story_id: string;
  title: string;
  steps: number;
}

export type AssistantAction = NavigateAction | HighlightAction | StoryOfferAction;

/** Where the visitor is in a guided story. The server checks both fields. */
export interface StoryPosition {
  id: string;
  step: number;
}

/** What the server says about the step it just told. */
export interface StoryInfo {
  id: string;
  step: number;
  of: number;
  title: string;
  step_title: string;
}

export interface StorySummary {
  id: string;
  title: string;
  summary: string;
  steps: { title: string; label: string }[];
}

export interface AssistantReply {
  content: string;
  sources: AssistantSource[];
  /** Only action types this client knows; others are ignored. */
  actions: AssistantAction[];
  story: StoryInfo | null;
  /** Messages left in this conversation, when the server says. */
  remaining?: number;
}

export interface AskOptions {
  story?: StoryPosition;
  signal?: AbortSignal;
}

/** Thrown with a message that is safe to show the visitor. */
export class AssistantError extends Error {
  /** True when the server wants a Turnstile check before the next message. */
  readonly captcha: boolean;
  /** True when the assistant is switched off. */
  readonly off: boolean;
  /** Message key in the `chat` area, set when the text is ours rather than the server's. */
  readonly key: string | undefined;

  constructor(message: string, flags: { captcha?: boolean; off?: boolean; key?: string } = {}) {
    super(message);
    this.captcha = flags.captcha ?? false;
    this.off = flags.off ?? false;
    this.key = flags.key;
  }
}

// In memory only: a reload starts a fresh conversation, like the message list.
let sessionToken: string | null = null;

export function resetAssistantSession(): void {
  sessionToken = null;
}

type Body = { code?: string; detail?: unknown; session?: unknown } & Record<string, unknown>;

async function send(
  path: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<{ status: number; body: Body }> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers as Record<string, string>) },
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new AssistantError("Could not reach the assistant. Check your connection and try again.", {
      key: "errors.network",
    });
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
  if (status === 428) {
    return new AssistantError("Please complete the check to continue.", { captcha: true, key: "errors.check" });
  }
  if (status === 503) {
    return new AssistantError(detail ?? "The assistant is switched off for now.", {
      off: true,
      key: detail ? undefined : "errors.off",
    });
  }
  if (status === 429) {
    return new AssistantError(detail ?? "Too many messages. Please wait a moment and try again.", {
      key: detail ? undefined : "errors.rateLimit",
    });
  }
  if (status === 400 || status === 413 || status === 415) {
    return new AssistantError("The assistant could not process that message. Please rephrase it.", {
      key: "errors.rejected",
    });
  }
  return new AssistantError("The assistant is temporarily unavailable. Please try again.", {
    key: "errors.unavailable",
  });
}

async function ensureSession(signal: AbortSignal): Promise<string> {
  if (sessionToken) return sessionToken;
  const { status, body } = await send("/session/", { method: "POST", body: "{}" }, signal);
  if (status !== 201 || typeof body.session !== "string") throw toError(status, body);
  sessionToken = body.session;
  return sessionToken;
}

function withTimeout(outer: AbortSignal | undefined, ms: number) {
  // AbortSignal.any / .timeout are missing on older browsers (Safari < 17.4),
  // so combine the caller's signal and the timeout by hand.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onOuter = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", onOuter, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuter);
    },
  };
}

/** Sends one new message; the server keeps the conversation. */
export async function askAssistant(message: string, options: AskOptions = {}): Promise<AssistantReply> {
  const { signal, done } = withTimeout(options.signal, TIMEOUT_MS);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await ensureSession(signal);
      const { status, body } = await send(
        "/chat/",
        {
          method: "POST",
          headers: { [SESSION_HEADER]: token },
          // This widget is on the public site, so the server may link to its record pages.
          body: JSON.stringify({
            message,
            context: { surface: "public" },
            ...(options.story ? { story: options.story } : {}),
          }),
        },
        signal,
      );
      if (status === 401 && body.code === "session_required" && attempt === 0) {
        sessionToken = null; // expired on the server: start over once
        continue;
      }
      if (status !== 200) throw toError(status, body);
      const content = (body.message as { content?: string } | undefined)?.content;
      if (!content) throw new AssistantError("The assistant returned an empty reply. Please try again.", { key: "errors.empty" });
      return {
        content,
        sources: Array.isArray(body.sources) ? (body.sources as AssistantSource[]) : [],
        actions: (Array.isArray(body.actions) ? body.actions : []).filter(isKnownAction),
        story: parseStoryInfo(body.story),
        ...remainingOf(body),
      };
    }
    throw new AssistantError("The assistant is temporarily unavailable. Please try again.", {
      key: "errors.unavailable",
    });
  } finally {
    done();
  }
}

function remainingOf(body: Body): { remaining?: number } {
  const left = (body.session as { remaining?: unknown } | undefined)?.remaining;
  return typeof left === "number" ? { remaining: left } : {};
}

/** Messages of the visitor's own transcript sent to their model; matches the server's MAX_HISTORY. */
const BYOK_HISTORY = 12;

/**
 * One turn on the visitor's own model. The server checks the session and limits
 * and returns the prompt with the routes and stories a reply may name; the
 * browser then calls the visitor's provider, so the key never reaches us.
 */
export async function askOwnModel(
  message: string,
  config: ByokConfig,
  history: ByokMessage[],
  options: AskOptions = {},
): Promise<AssistantReply> {
  const { signal, done } = withTimeout(options.signal, TIMEOUT_MS);
  let body: Body | null = null;
  try {
    for (let attempt = 0; attempt < 2 && !body; attempt++) {
      const token = await ensureSession(signal);
      const res = await send(
        "/context/",
        {
          method: "POST",
          headers: { [SESSION_HEADER]: token },
          body: JSON.stringify({
            message,
            context: { surface: "public" },
            ...(options.story ? { story: options.story } : {}),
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
  if (!body) throw new AssistantError("The assistant is temporarily unavailable. Please try again.", {
      key: "errors.unavailable",
    });

  const fixed = (Array.isArray(body.actions) ? body.actions : []).filter(isKnownAction);
  const base = {
    sources: Array.isArray(body.sources) ? (body.sources as AssistantSource[]) : [],
    story: parseStoryInfo(body.story),
    ...remainingOf(body),
  };
  if (typeof body.notice === "string" && body.notice) return { ...base, content: body.notice, actions: fixed };
  if (typeof body.system !== "string" || !body.system) {
    throw new AssistantError("The assistant is temporarily unavailable. Please try again.", {
      key: "errors.unavailable",
    });
  }
  const raw = await byokChat({
    config,
    system: body.system,
    messages: [...history.slice(-BYOK_HISTORY), { role: "user", content: message }],
    maxTokens: 1200,
    temperature: 0.25,
    signal: options.signal,
  });
  const { text, route, story } = parseTrailers(raw);
  // A story step's page comes from the step, never from the model.
  if (base.story) return { ...base, content: text || "No response.", actions: fixed };
  const table = <T,>(value: unknown) => (value && typeof value === "object" ? (value as Record<string, T>) : {});
  const actions = [
    resolveRoute(route, table<NavigateAction>(body.routes)),
    resolveStoryOffer(story, table<StoryOfferAction>(body.stories)),
  ].filter((a): a is NavigateAction | StoryOfferAction => isKnownAction(a));
  return { ...base, content: text || "No response.", actions };
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isKnownAction(a: unknown): a is AssistantAction {
  if (!a || typeof a !== "object") return false;
  const x = a as Record<string, unknown>;
  if (x.type === "navigate") {
    // Internal paths only: the server never sends a URL, and neither does this client accept one.
    return typeof x.path === "string" && x.path.startsWith("/") && !x.path.startsWith("//");
  }
  if (x.type === "highlight") return typeof x.anchor_id === "string" && SLUG.test(x.anchor_id);
  if (x.type === "story_offer") {
    return typeof x.story_id === "string" && SLUG.test(x.story_id) && typeof x.title === "string";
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
export async function fetchStories(): Promise<StorySummary[]> {
  const { signal, done } = withTimeout(undefined, 8_000);
  try {
    const { status, body } = await send("/stories/", { method: "GET" }, signal);
    if (status !== 200 || !Array.isArray(body.stories)) return [];
    return (body.stories as StorySummary[]).filter(
      (s) => typeof s?.id === "string" && SLUG.test(s.id) && Array.isArray(s.steps) && s.steps.length > 0,
    );
  } catch {
    return [];
  } finally {
    done();
  }
}

/** Passes the Turnstile token to the server; true when the check passed. */
export async function verifyAssistantCaptcha(token: string): Promise<boolean> {
  const { signal, done } = withTimeout(undefined, 20_000);
  try {
    const session = await ensureSession(signal);
    const { status } = await send(
      "/session/verify/",
      { method: "POST", headers: { [SESSION_HEADER]: session }, body: JSON.stringify({ token }) },
      signal,
    );
    return status === 200;
  } finally {
    done();
  }
}

/** Whether the assistant is on; fails open so a blip does not hide it. */
export async function getAssistantStatus(): Promise<{ enabled: boolean; message: string }> {
  const { signal, done } = withTimeout(undefined, 8_000);
  try {
    const { status, body } = await send("/status/", { method: "GET" }, signal);
    if (status !== 200) return { enabled: true, message: "" };
    return { enabled: body.enabled !== false, message: typeof body.message === "string" ? body.message : "" };
  } catch {
    return { enabled: true, message: "" };
  } finally {
    done();
  }
}
