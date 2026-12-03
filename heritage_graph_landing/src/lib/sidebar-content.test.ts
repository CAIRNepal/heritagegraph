import { describe, expect, it } from "vitest";
import { selectSidebar, type SidebarContent } from "./sidebar-content";

const content: SidebarContent = {
  feature: { title: "Default feature", blurb: "b", href: "/explore" },
  featureBySlug: { a: { title: "A feature", blurb: "b", href: "/heritage/a" } },
  editorial: [
    { id: "e1", title: "E1", curator: "Team", slugs: ["x"] },
    { id: "e2", title: "E2", curator: "Team", slugs: ["a", "b"] },
  ],
  community: [
    { id: "c1", title: "C1", curator: "U", slugs: ["x"] },
    { id: "c2", title: "C2", curator: "U", slugs: ["a"] },
  ],
  quizzes: [
    { id: "q1", title: "Q1", questionCount: 5, categories: ["festivals"] },
    { id: "q2", title: "Q2", questionCount: 5, categories: ["monuments"] },
  ],
};

describe("selectSidebar", () => {
  it("uses the record-specific feature when present, else the default", () => {
    expect(selectSidebar(content, { slug: "a", category: "monuments" }).feature.title).toBe("A feature");
    expect(selectSidebar(content, { slug: "z", category: "monuments" }).feature.title).toBe("Default feature");
  });

  it("puts collections containing the record first", () => {
    const s = selectSidebar(content, { slug: "a", category: "monuments" });
    expect(s.editorial.map((c) => c.id)).toEqual(["e2", "e1"]);
    expect(s.community.map((c) => c.id)).toEqual(["c2", "c1"]);
  });

  it("puts quizzes matching the category first and respects the limit", () => {
    const s = selectSidebar(content, { slug: "a", category: "monuments" }, 1);
    expect(s.quizzes.map((q) => q.id)).toEqual(["q2"]);
    expect(s.editorial).toHaveLength(1);
  });
});
