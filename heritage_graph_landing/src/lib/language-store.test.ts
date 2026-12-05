// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getLanguage, setLanguage, subscribeLanguage } from "./language-store";

beforeEach(() => localStorage.clear());

describe("language store", () => {
  it("defaults to English and persists the choice", () => {
    expect(getLanguage()).toBe("en");
    setLanguage("ne");
    expect(getLanguage()).toBe("ne");
    expect(localStorage.getItem("hg.lang")).toBe("ne");
  });
  it("ignores corrupt values and notifies subscribers", () => {
    localStorage.setItem("hg.lang", "klingon");
    expect(getLanguage()).toBe("en");
    const fn = vi.fn();
    const off = subscribeLanguage(fn);
    setLanguage("ne");
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    setLanguage("en");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
