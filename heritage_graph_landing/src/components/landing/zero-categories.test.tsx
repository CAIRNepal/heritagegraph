import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { APP_URL } from "@/lib/config";

import { CategoryStatsView } from "./CategoryStats";
import { CountryStatsView } from "./CountryStats";

const counts = {
  monuments: 3, festivals: 1, deities: 1, persons: 1, guthis: 0, rituals: 0,
  places: 0, traditions: 0, iconography: 0, events: 0, objects: 0, manuscripts: 0, documents: 0,
};

describe("categories with nothing in them", () => {
  it("invite a first record in the main band instead of showing 0", () => {
    const html = renderToStaticMarkup(<CategoryStatsView counts={counts} />);
    expect(html).toContain(`href="${APP_URL}/contribute"`);
    expect(html).toContain("Add the first record");
    expect(html).not.toContain('href="/explore?category=guthis"');
  });

  it("are left out of a country's breakdown", () => {
    const html = renderToStaticMarkup(
      <CountryStatsView countries={[{ code: "NP", count: 6, categories: counts }]} />,
    );
    expect(html).toContain("category=monuments");
    expect(html).not.toContain("Guthis");
  });
});
