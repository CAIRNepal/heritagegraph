// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const intents = [
  { registryKey: "entity", hubCategory: "general", route: "/contribute/cultural-entity", emoji: "x", shortDescription: "Something that fits nothing else", description: "", difficulty: "beginner" },
  { registryKey: "monument", hubCategory: "places", route: "/contribute/monument", emoji: "x", shortDescription: "A built heritage site", description: "", difficulty: "beginner" },
  { registryKey: "person", hubCategory: "social", route: "/contribute/person", emoji: "x", shortDescription: "Someone who shaped heritage", description: "", difficulty: "beginner" },
  { registryKey: "entity_proposal", hubCategory: "social", route: "/contribute/entity-proposal", emoji: "x", shortDescription: "Mark duplicate records", description: "", difficulty: "intermediate" },
  { registryKey: "festival", hubCategory: "events", route: "/contribute/festival", emoji: "x", shortDescription: "A yearly celebration", description: "", difficulty: "intermediate" },
  { registryKey: "consecration", hubCategory: "events", route: "/contribute/consecration", emoji: "x", shortDescription: "A rite that makes a place sacred", description: "", difficulty: "advanced" },
];

vi.mock("@/lib/ontology/OntologyProvider", () => ({
  useOntology: () => ({
    registry: {
      classes: {},
      contribute_hub: { hubCategories: [], intents, quickStart: ["entity", "festival", "entity_proposal"] },
    },
    reload: vi.fn(),
    degradedReason: null,
  }),
}));

// Message keys resolve to themselves, with any values appended, so controls are findable by key.
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).join(" ")}` : key,
}));

import ContributeDashboard from "../page-client";

afterEach(cleanup);

function typeList() {
  return screen.getByRole("region", { name: "whatAreYouAdding" });
}

describe("Contribute hub", () => {
  it("offers the three ways in, with 'my submissions' in the header", () => {
    render(<ContributeDashboard />);
    const ways = screen.getByRole("region", { name: "waysLabel" });
    const hrefs = within(ways).getAllByRole("link").map((a) => a.getAttribute("href"));
    // Quick starts lead to forms; the catch-all and the duplicate task are not offered as starts.
    expect(hrefs).toEqual(["/contribute/festival", "#add-new", "/contribute/improve", "/contribute/dataset"]);
    expect(screen.getByRole("link", { name: "quick.mySubmissions" }).getAttribute("href")).toBe(
      "/contribute/my-contributions",
    );
  });

  it("lists types as links grouped by journey, catch-all last and the duplicate task kept out", () => {
    render(<ContributeDashboard />);
    const places = screen.getByRole("region", { name: "journeys.places.label" });
    const names = within(places).getAllByRole("link").map((a) => a.textContent);
    expect(names[0]).toMatch(/Monument/);
    expect(names[names.length - 1]).toMatch(/fits nothing else/);
    expect(within(typeList()).queryByRole("link", { name: /Mark duplicate/ })).toBeNull();
    expect(within(typeList()).queryByRole("link", { name: /Consecration/i })).toBeNull();
    // The duplicate task still has its own entry under other ways to help.
    expect(screen.getByRole("link", { name: /quick\.duplicate/ }).getAttribute("href")).toBe(
      "/contribute/entity-proposal",
    );
  });

  it("reveals specialist types on request and hides them again", async () => {
    render(<ContributeDashboard />);
    const toggle = screen.getByRole("button", { name: "showSpecialist 1" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(toggle);
    expect(within(typeList()).getByRole("link", { name: /Consecration/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "hideSpecialist" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("filters types by everyday words, searching specialist types too, and offers a way out when nothing matches", async () => {
    render(<ContributeDashboard />);
    const box = screen.getByRole("searchbox");
    await userEvent.type(box, "sacred");
    expect(within(typeList()).getByRole("link", { name: /Consecration/i })).toBeTruthy();
    expect(within(typeList()).queryByRole("link", { name: /Monument/ })).toBeNull();

    await userEvent.clear(box);
    await userEvent.type(box, "zzzz");
    expect(screen.getByText("noMatch")).toBeTruthy();
    expect(screen.getByRole("link", { name: "searchExisting" }).getAttribute("href")).toBe("/contribute/improve");
  });
});
