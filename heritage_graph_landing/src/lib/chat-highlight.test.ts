// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHighlight, highlightAnchor } from "./chat-highlight";

function page(html: string) {
  document.body.innerHTML = html;
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  return scroll;
}

function reducedMotion(on: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: on }) as unknown as typeof window.matchMedia;
}

describe("highlightAnchor", () => {
  beforeEach(() => reducedMotion(false));
  afterEach(() => {
    clearHighlight();
    document.body.innerHTML = "";
  });

  it("scrolls to the element, focuses it and outlines it", () => {
    const scroll = page('<section data-hg-anchor="record-where">Where</section>');
    expect(highlightAnchor("record-where")).toBe(true);
    const el = document.querySelector("[data-hg-anchor]") as HTMLElement;
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(document.activeElement).toBe(el);
    expect(el.hasAttribute("data-hg-highlight")).toBe(true);
  });

  it("does not animate when the visitor prefers reduced motion", () => {
    reducedMotion(true);
    const scroll = page('<section data-hg-anchor="record-where">x</section>');
    highlightAnchor("record-where");
    expect(scroll).toHaveBeenCalledWith({ behavior: "auto", block: "center" });
  });

  it("does nothing when the page has no such anchor", () => {
    const scroll = page('<section data-hg-anchor="record-where">x</section>');
    expect(highlightAnchor("record-gallery")).toBe(false);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("never treats the id as a selector", () => {
    page('<section data-hg-anchor="record-where">x</section>');
    for (const bad of ['"] , body [x="', "a b", "record-where, body", "", "RECORD", "x1"]) {
      expect(highlightAnchor(bad)).toBe(false);
    }
  });

  it("removes the outline and the temporary tabindex when cleared", () => {
    page('<section data-hg-anchor="record-where">x</section>');
    const el = document.querySelector("[data-hg-anchor]") as HTMLElement;
    highlightAnchor("record-where");
    clearHighlight();
    expect(el.hasAttribute("data-hg-highlight")).toBe(false);
    expect(el.hasAttribute("tabindex")).toBe(false);
  });

  it("keeps an existing tabindex", () => {
    page('<section tabindex="0" data-hg-anchor="record-where">x</section>');
    const el = document.querySelector("[data-hg-anchor]") as HTMLElement;
    highlightAnchor("record-where");
    clearHighlight();
    expect(el.getAttribute("tabindex")).toBe("0");
  });

  it("fades the mark out after the hold, then removes it", () => {
    vi.useFakeTimers();
    try {
      page('<section data-hg-anchor="record-where">x</section>');
      const el = document.querySelector("[data-hg-anchor]") as HTMLElement;
      highlightAnchor("record-where");
      vi.advanceTimersByTime(6000);
      expect(el.getAttribute("data-hg-highlight")).toBe("leaving");
      vi.advanceTimersByTime(480);
      expect(el.hasAttribute("data-hg-highlight")).toBe(false);
      expect(el.hasAttribute("tabindex")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls a tall element to its top so its heading stays in view", () => {
    const scroll = page('<section data-hg-anchor="record-where">x</section>');
    const el = document.querySelector("[data-hg-anchor]") as HTMLElement;
    el.getBoundingClientRect = () => ({ height: window.innerHeight }) as DOMRect;
    highlightAnchor("record-where");
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("moves the outline when a second anchor is highlighted", () => {
    page('<h1 data-hg-anchor="record-title">T</h1><section data-hg-anchor="record-where">W</section>');
    highlightAnchor("record-title");
    highlightAnchor("record-where");
    expect(document.querySelectorAll("[data-hg-highlight]")).toHaveLength(1);
  });
});
