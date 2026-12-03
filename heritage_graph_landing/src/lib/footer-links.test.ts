import { describe, expect, it } from "vitest";

import { APP_URL } from "./config";
import { comingSoonHref, FOOTER_COLUMNS } from "./footer-links";

const LANDING_PATHS = ["/", "/explore", "/api"];

describe("footer links", () => {
  it("has the five spec columns in order", () => {
    expect(FOOTER_COLUMNS.map((c) => c.title)).toEqual([
      "Explore",
      "Learn",
      "About",
      "Support",
      "Legal",
    ]);
  });

  it("never has an empty label or href", () => {
    for (const col of FOOTER_COLUMNS)
      for (const l of col.links) {
        expect(l.label.trim()).not.toBe("");
        expect(l.href.trim()).not.toBe("");
        expect(l.href).not.toBe("#");
      }
  });

  it("only points at landing pages, the main app, or coming-soon", () => {
    for (const col of FOOTER_COLUMNS)
      for (const l of col.links) {
        const ok =
          l.href.startsWith(APP_URL + "/") ||
          l.href.startsWith("/coming-soon?page=") ||
          l.href.startsWith("/heritage/") ||
          LANDING_PATHS.includes(l.href.split("?")[0]);
        expect(ok, `${l.label} -> ${l.href}`).toBe(true);
      }
  });

  it("builds an encoded coming-soon href", () => {
    expect(comingSoonHref("Help centre")).toBe("/coming-soon?page=Help%20centre");
  });
});
