import { describe, expect, it } from "vitest";

import { APP_URL } from "./config";
import { MENU_GROUPS } from "./menu-groups";

describe("MENU_GROUPS", () => {
  it("has the four spec groups in order", () => {
    expect(MENU_GROUPS.map((g) => g.title)).toEqual(["Explore", "By theme", "Learn", "Visit"]);
  });
  it("only links to built pages, the main app, or coming-soon", () => {
    for (const link of MENU_GROUPS.flatMap((g) => g.links)) {
      const ok =
        link.href.startsWith("/explore") ||
        link.href === "/api" ||
        link.href.startsWith("/coming-soon?page=") ||
        link.href.startsWith(APP_URL);
      expect(ok, link.href).toBe(true);
    }
  });
  it("lists the six categories under By theme", () => {
    expect(MENU_GROUPS[1].links).toHaveLength(6);
  });
});
