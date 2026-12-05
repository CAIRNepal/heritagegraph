import { describe, expect, it } from "vitest";

import { APP_URL } from "./config";
import { FOOTER_COLUMNS } from "./footer-links";

const LANDING_PATHS = ["/", "/explore", "/api", "/how-it-works"];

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

  it("only points at landing pages or the main app, never a placeholder route", () => {
    for (const col of FOOTER_COLUMNS)
      for (const l of col.links) {
        const ok =
          l.href.startsWith(APP_URL + "/") ||
          l.href.startsWith("/heritage/") ||
          LANDING_PATHS.includes(l.href.split("?")[0]);
        expect(ok, `${l.label} -> ${l.href}`).toBe(true);
      }
  });

  it("links only to main-app pages that exist", () => {
    const EXISTING = ["/atlas", "/stories", "/methods", "/about", "/team", "/community", "/contribute", "/auth/login", "/services", "/privacy", "/terms"];
    const appPaths = FOOTER_COLUMNS.flatMap((c) => c.links)
      .filter((l) => l.href.startsWith(APP_URL + "/"))
      .map((l) => l.href.slice(APP_URL.length));
    for (const p of appPaths) expect(EXISTING, p).toContain(p);
  });
});
