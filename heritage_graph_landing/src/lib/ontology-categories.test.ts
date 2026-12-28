import { holdings } from "./record-insights";
import { describe, expect, it } from "vitest";

import { toRecord } from "@/lib/catalog-mapping";
import { searchScopes } from "@/lib/header-search";
import { offeredCategories } from "@/lib/heritage-record";
import { footerColumns } from "@/lib/footer-links";
import { menuGroups } from "@/lib/menu-groups";
import { statColumns } from "@/lib/stat-columns";
import { apiRecord } from "@/test/fixtures";

describe("later categories", () => {
  it("are offered only once they hold a record", () => {
    expect(offeredCategories({ places: 0 })).toHaveLength(6);
    expect(offeredCategories({ places: 3, events: 0 })).toContain("places");
    expect(offeredCategories({ places: 3, events: 0 })).not.toContain("events");
  });

  it("appear in the menu, search box and footer when offered", () => {
    const offered = offeredCategories({ traditions: 1 });
    expect(menuGroups(offered)[1].links.map((l) => l.href)).toContain("/explore?category=traditions");
    expect(searchScopes(offered).map((s) => s.key)).toContain("traditions");
    const links = footerColumns(offered)[0].links.map((l) => l.href);
    expect(links).toContain("/explore?category=traditions");
    expect(links).not.toContain("/explore?category=places");
  });

  it("fill at most two rows of the category band", () => {
    expect(statColumns(6)).toContain("16.666%");
    expect(statColumns(8)).toContain("25%");
    expect(statColumns(10, "xl")).toBe("xl:basis-[calc(20%-1px)]");
  });
});

describe("dated events on a record", () => {
  const event = {
    type: "production",
    label: "Production",
    name: "Test production",
    date: "",
    date_earliest: "",
    date_latest: "",
    parts: [{ role: "Place", name: "Test Square", id: "hg-location-1", category: "places" }],
    source_citation: "",
  };

  it("show as a timeline even when there is only one, dated or not", () => {
    const [era] = toRecord(apiRecord({ events: [event] })).timeline;
    expect(era.events).toEqual([
      {
        title: "Test production",
        summary: "Production",
        date: "",
        type: "production",
        earliest: "",
        latest: "",
        parts: [{ role: "Place", name: "Test Square", slug: "hg-location-1" }],
      },
    ]);
  });

  it("are absent from records without any", () => {
    expect(toRecord(apiRecord()).timeline).toEqual([]);
  });
});

describe("connections held by a record", () => {
  it("counts the group totals, not only the links listed on the record", () => {
    const groups = [{ predicate: "has_current_location", direction: "in" as const, label: "Place of", total: 70 }];
    const links = holdings(toRecord(apiRecord({ relation_groups: groups }))).find((h) => h.key === "links");
    expect(links?.detail).toBe("70 links");
  });
});
