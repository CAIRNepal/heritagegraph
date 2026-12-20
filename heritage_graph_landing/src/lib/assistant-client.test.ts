import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askAssistant, fetchStories, resetAssistantSession } from "./assistant-client";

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
  body: { message: { content: "Hello" }, actions: [], sources: [], session: { remaining: 9 }, ...extra },
});

describe("landing assistant client", () => {
  beforeEach(() => resetAssistantSession());
  afterEach(() => vi.unstubAllGlobals());

  it("tells the server it is the public surface and sends the story position", async () => {
    const calls = mockFetch([session, ok()]);
    await askAssistant("Tell me", { story: { id: "pashupatinath", step: 2 } });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      message: "Tell me",
      context: { surface: "public" },
      story: { id: "pashupatinath", step: 2 },
    });
  });

  it("keeps navigate, highlight and story offers, and drops anything else", async () => {
    mockFetch([
      session,
      ok({
        story: { id: "valley-festivals", step: 1, of: 3, title: "Festivals", step_title: "Indra Jatra" },
        actions: [
          { type: "navigate", route_id: "record", path: "/heritage/Q1", label: "A" },
          { type: "navigate", route_id: "x", path: "https://evil.test", label: "B" },
          { type: "navigate", route_id: "x", path: "//evil.test", label: "C" },
          { type: "highlight", anchor_id: "record-where", label: "Where it is" },
          { type: "highlight", anchor_id: "div > a", label: "bad" },
          { type: "story_offer", story_id: "durbar-squares", title: "Squares", steps: 3 },
          { type: "story_offer", story_id: "../x", title: "bad", steps: 1 },
          { type: "run_script", src: "x" },
        ],
      }),
    ]);
    const reply = await askAssistant("hi");
    expect(reply.actions.map((a) => a.type)).toEqual(["navigate", "highlight", "story_offer"]);
    expect(reply.story).toMatchObject({ step: 1, of: 3, step_title: "Indra Jatra" });
  });

  it("has no story and no actions on a plain reply", async () => {
    mockFetch([session, ok()]);
    const reply = await askAssistant("hi");
    expect(reply.story).toBeNull();
    expect(reply.actions).toEqual([]);
  });

  it("lists stories and drops malformed ones", async () => {
    mockFetch([
      {
        status: 200,
        body: {
          stories: [
            { id: "a-story", title: "A", summary: "S", steps: [{ title: "One", label: "L" }] },
            { id: "Bad Id", title: "B", summary: "S", steps: [{ title: "One", label: "L" }] },
            { id: "empty", title: "C", summary: "S", steps: [] },
          ],
        },
      },
    ]);
    expect((await fetchStories()).map((s) => s.id)).toEqual(["a-story"]);
  });

  it("returns no stories when the list cannot load", async () => {
    mockFetch([{ status: 500, body: {} }]);
    expect(await fetchStories()).toEqual([]);
  });
});
