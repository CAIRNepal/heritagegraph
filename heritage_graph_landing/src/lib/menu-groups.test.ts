import { describe, expect, it } from "vitest";

import { APP_URL } from "./config";
import { MENU_GROUPS } from "./menu-groups";

describe("MENU_GROUPS", () => {
  it("has the four spec groups in order", () => {
    expect(MENU_GROUPS.map((g) => g.title)).toEqual(["Explore", "By category", "Learn", "Take part"]);
  });
  it("only links to built pages or the main app", () => {
    for (const link of MENU_GROUPS.flatMap((g) => g.links)) {
      const ok =
        link.href.startsWith("/explore") ||
        link.href === "/api" ||
        link.href === "/how-it-works" ||
        link.href === "/saved" ||
        link.href.startsWith(APP_URL);
      expect(ok, link.href).toBe(true);
    }
  });
  it("lists the six categories under By theme", () => {
    expect(MENU_GROUPS[1].links).toHaveLength(6);
  });
});
