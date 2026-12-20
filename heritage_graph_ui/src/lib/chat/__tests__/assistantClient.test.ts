import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AssistantError,
  fetchStories,
  getAssistantStatus,
  postAssistantChat,
  resetAssistantSession,
} from "../assistantClient";

type Reply = { status: number; body: unknown };

function mockFetch(replies: Reply[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      const r = replies.shift();
      if (!r) throw new Error("unexpected request");
      return { status: r.status, json: async () => r.body } as Response;
    }),
  );
  return calls;
}

const session = { status: 201, body: { session: "tok-1" } };
const ok = (extra: object = {}) => ({
  status: 200,
  body: { message: { content: " Hello " }, actions: [], sources: [], session: { remaining: 9 }, ...extra },
});

describe("assistant client", () => {
  beforeEach(() => resetAssistantSession());
  afterEach(() => vi.unstubAllGlobals());

  it("opens a session, then sends only the new message with the session header", async () => {
    const calls = mockFetch([session, ok()]);
    const reply = await postAssistantChat({ message: "hi" });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain("/api/v1/assistant/session/");
    const chat = calls[1];
    expect(chat.url).toContain("/api/v1/assistant/chat/");
    expect(JSON.parse(String(chat.init.body))).toEqual({ message: "hi" });
    expect((chat.init.headers as Record<string, string>)["X-HG-Chat-Session"]).toBe("tok-1");
    expect(reply).toMatchObject({ content: "Hello", remaining: 9 });
  });

  it("reuses the session for later messages", async () => {
    const calls = mockFetch([session, ok(), ok()]);
    await postAssistantChat({ message: "one" });
    await postAssistantChat({ message: "two" });
    expect(calls.filter((c) => c.url.includes("/session/"))).toHaveLength(1);
  });

  it("starts a new session once when the server says it expired", async () => {
    const calls = mockFetch([
      session,
      { status: 401, body: { code: "session_required" } },
      { status: 201, body: { session: "tok-2" } },
      ok(),
    ]);
    await postAssistantChat({ message: "hi" });
    expect((calls[3].init.headers as Record<string, string>)["X-HG-Chat-Session"]).toBe("tok-2");
  });

  it("keeps only navigate actions that point at an internal path", async () => {
    mockFetch([
      session,
      ok({
        actions: [
          { type: "navigate", route_id: "about", path: "/about", label: "About" },
          { type: "navigate", route_id: "x", path: "https://evil.test", label: "X" },
          { type: "navigate", route_id: "y", path: "//evil.test", label: "Y" },
          { type: "highlight", anchor_id: "z" },
        ],
      }),
    ]);
    const reply = await postAssistantChat({ message: "hi" });
    expect(reply.actions.map((a) => (a.type === "navigate" ? a.route_id : a.type))).toEqual(["about"]);
  });

  it.each([
    [428, { code: "captcha_required" }, "captcha_required"],
    [503, { code: "assistant_unavailable", detail: "Off." }, "off"],
    [429, { code: "session_limit" }, "session_limit"],
    [429, { code: "assistant_busy" }, "busy"],
    [400, { code: "invalid_request" }, "invalid"],
    [502, {}, "unavailable"],
  ])("maps status %i to %s", async (status, body, code) => {
    mockFetch([session, { status, body }]);
    await expect(postAssistantChat({ message: "hi" })).rejects.toMatchObject({ code });
  });

  it("reports a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(postAssistantChat({ message: "hi" })).rejects.toBeInstanceOf(AssistantError);
  });

  it("status fails open on a network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("down"))));
    expect(await getAssistantStatus()).toEqual({ enabled: true, message: "" });
  });

  it("status reports an off assistant", async () => {
    mockFetch([{ status: 200, body: { enabled: false, message: "Off for now." } }]);
    expect(await getAssistantStatus()).toEqual({ enabled: false, message: "Off for now." });
  });
});

describe("guided stories", () => {
  beforeEach(() => resetAssistantSession());
  afterEach(() => vi.unstubAllGlobals());

  it("sends the story position with the message", async () => {
    const calls = mockFetch([session, ok()]);
    await postAssistantChat({ message: "Tell me", story: { id: "pashupatinath", step: 2 } });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      message: "Tell me",
      story: { id: "pashupatinath", step: 2 },
    });
  });

  it("reads the story info and a story offer, and ignores unknown actions", async () => {
    mockFetch([
      session,
      ok({
        story: { id: "pashupatinath", step: 2, of: 3, title: "Pashupatinath", step_title: "The deity" },
        actions: [
          { type: "story_offer", story_id: "valley-festivals", title: "Festivals", steps: 3 },
          { type: "story_offer", story_id: "../etc", title: "Bad", steps: 1 },
          { type: "highlight", anchor_id: "x" },
          { type: "navigate", route_id: "home", path: "https://evil.test", label: "Home" },
        ],
      }),
    ]);
    const reply = await postAssistantChat({ message: "hi" });
    expect(reply.story).toMatchObject({ step: 2, of: 3, step_title: "The deity" });
    expect(reply.actions).toEqual([
      { type: "story_offer", story_id: "valley-festivals", title: "Festivals", steps: 3 },
    ]);
  });

  it("has no story on a plain reply", async () => {
    mockFetch([session, ok()]);
    expect((await postAssistantChat({ message: "hi" })).story).toBeNull();
  });

  it("lists stories and drops malformed entries", async () => {
    mockFetch([
      {
        status: 200,
        body: {
          stories: [
            { id: "a-story", title: "A", summary: "S", steps: [{ title: "One", label: "L" }] },
            { id: "Bad Id", title: "B", summary: "S", steps: [{ title: "One", label: "L" }] },
            { id: "no-steps", title: "C", summary: "S", steps: [] },
          ],
        },
      },
    ]);
    expect((await fetchStories()).map((s) => s.id)).toEqual(["a-story"]);
  });

  it("returns no stories when the list cannot be loaded", async () => {
    mockFetch([{ status: 500, body: {} }]);
    expect(await fetchStories()).toEqual([]);
  });
});
