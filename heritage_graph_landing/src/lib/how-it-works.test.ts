import { describe, expect, it } from "vitest";

import {
  CONTRIBUTION_MODES,
  CONTRIBUTOR_JOURNEY,
  REVIEWER_JOURNEY,
  ROLES,
  ROLE_PATHS,
} from "./how-it-works";

const links = [
  ...CONTRIBUTOR_JOURNEY.flatMap((s) => (s.link ? [s.link] : [])),
  ...REVIEWER_JOURNEY.flatMap((s) => (s.link ? [s.link] : [])),
  ...CONTRIBUTION_MODES.flatMap((m) => (m.link ? [m.link] : [])),
  ...ROLE_PATHS.flatMap((p) => (p.link ? [p.link] : [])),
];

describe("how-it-works content", () => {
  it("gives every stage, mode and role a unique id", () => {
    for (const list of [CONTRIBUTOR_JOURNEY, REVIEWER_JOURNEY, CONTRIBUTION_MODES, ROLES, ROLE_PATHS]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("only links to this site or an absolute app URL, never a placeholder", () => {
    for (const l of links) {
      expect(l.label.length).toBeGreaterThan(0);
      expect(l.href.startsWith("/") || /^https?:\/\//.test(l.href)).toBe(true);
      expect(l.href).not.toContain("#");
    }
  });

  it("lists seven ways to contribute and only the QR way needs no account", () => {
    expect(CONTRIBUTION_MODES).toHaveLength(7);
    expect(CONTRIBUTION_MODES.filter((m) => !m.signIn).map((m) => m.id)).toEqual(["qr"]);
  });

  it("lets people ask for the first three roles and appoints the rest", () => {
    expect(ROLES.filter((r) => !r.appointed).map((r) => r.id)).toEqual([
      "visitor",
      "contributor",
      "community-reviewer",
    ]);
  });
});
