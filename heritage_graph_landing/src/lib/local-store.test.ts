import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RECENT_CAP,
  clearAll,
  clearRecent,
  getSnapshot,
  recordView,
  subscribe,
  toggleSaved,
  toggleVisited,
} from "@/lib/local-store";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("local-store", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", fakeStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts empty", () => {
    expect(getSnapshot()).toEqual({ saved: [], visited: [], recent: [] });
  });

  it("toggles saved on and off", () => {
    toggleSaved("a");
    toggleSaved("b");
    expect(getSnapshot().saved).toEqual(["b", "a"]);
    toggleSaved("a");
    expect(getSnapshot().saved).toEqual(["b"]);
  });

  it("toggles visited independently of saved", () => {
    toggleVisited("a");
    expect(getSnapshot().visited).toEqual(["a"]);
    expect(getSnapshot().saved).toEqual([]);
    toggleVisited("a");
    expect(getSnapshot().visited).toEqual([]);
  });

  it("persists across reads of the same storage", () => {
    toggleSaved("a");
    expect(JSON.parse(localStorage.getItem("hg.saved") as string)).toEqual(["a"]);
  });

  it("records recents newest first without duplicates", () => {
    recordView("a");
    recordView("b");
    recordView("a");
    expect(getSnapshot().recent).toEqual(["a", "b"]);
  });

  it("caps recents", () => {
    for (let i = 0; i < RECENT_CAP + 5; i++) recordView(`r${i}`);
    const { recent } = getSnapshot();
    expect(recent).toHaveLength(RECENT_CAP);
    expect(recent[0]).toBe(`r${RECENT_CAP + 4}`);
  });

  it("clears recents only, and clears everything", () => {
    toggleSaved("a");
    recordView("a");
    clearRecent();
    expect(getSnapshot()).toEqual({ saved: ["a"], visited: [], recent: [] });
    recordView("a");
    clearAll();
    expect(getSnapshot()).toEqual({ saved: [], visited: [], recent: [] });
  });

  it("returns a stable snapshot until data changes", () => {
    toggleSaved("a");
    expect(getSnapshot()).toBe(getSnapshot());
  });

  it("notifies subscribers and supports unsubscribe", () => {
    const fn = vi.fn();
    const off = subscribe(fn);
    toggleSaved("a");
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    toggleSaved("b");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("ignores corrupt stored data", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ "hg.saved": "{not json", "hg.visited": '{"x":1}', "hg.recent": '[1,"ok"]' }),
    );
    expect(getSnapshot()).toEqual({ saved: [], visited: [], recent: ["ok"] });
  });

  it("does not throw when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
      removeItem() {
        throw new Error("denied");
      },
    });
    expect(() => {
      toggleSaved("a");
      recordView("a");
      clearAll();
    }).not.toThrow();
    expect(getSnapshot()).toEqual({ saved: [], visited: [], recent: [] });
  });

  it("works when localStorage is undefined (SSR)", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(getSnapshot().saved).toEqual([]);
    expect(() => toggleSaved("a")).not.toThrow();
  });
});
