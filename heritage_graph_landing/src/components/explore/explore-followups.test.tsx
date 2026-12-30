// @vitest-environment jsdom
// Every record here is invented test data.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiMap } from "@/lib/catalog-api";
import { humanize } from "@/lib/catalog-mapping";
import { placeLabels } from "@/lib/map-labels";
import { mapFrame } from "@/lib/map-frame";
import type { BrowseResult } from "@/lib/record-source";
import { filterGroups } from "./ExploreFilters";
import { ExploreMap } from "./ExploreMap";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const map: ApiMap = {
  bbox: [85.2, 27.6, 85.4, 27.8],
  extent: "32.0,27.0,86.0,40.0",
  countries: [
    { code: "NP", mapped: 8, bbox: "85.2,27.6,85.4,27.8" },
    { code: "TR", mapped: 2, bbox: "28.9,39.8,33.0,41.2" },
  ],
  mapped: 10,
  not_mapped: 0,
  clusters: [{ lat: 27.65, lng: 85.25, count: 8, bbox: "85.2,27.6,85.3,27.7" }],
};

const areaHref = (bbox?: string) => (bbox ? `/explore?view=map&bbox=${bbox}` : "/explore?view=map");

function draw(over: Partial<Parameters<typeof ExploreMap>[0]> = {}) {
  return render(<ExploreMap map={map} listHref="/explore" areaHref={areaHref} narrowed={false} area="85.2,27.6,85.4,27.8" {...over} />);
}

describe("a map over two countries", () => {
  it("offers each country and both, marking the one in view", () => {
    draw();
    const nav = screen.getByRole("navigation", { name: "Map area" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/explore?view=map&bbox=85.2,27.6,85.4,27.8#results",
      "/explore?view=map&bbox=28.9,39.8,33.0,41.2#results",
      "/explore?view=map&bbox=32.0,27.0,86.0,40.0#results",
    ]);
    expect(links[0].getAttribute("aria-current")).toBe("true");
  });

  it("says how many are in view once an area is chosen", () => {
    draw({ narrowed: true });
    expect(screen.getByText(/8 of 10 records on the map are in view/)).toBeTruthy();
  });

  it("names towns for reference, and says where a view without one is", () => {
    draw();
    expect(screen.getByText("Kathmandu")).toBeTruthy();
    // Legible over borders and grid lines.
    expect(screen.getByText("Kathmandu").closest("span.map-halo")).toBeTruthy();
    cleanup();
    draw({
      narrowed: true,
      area: "85.45,27.70,85.46,27.71",
      map: { ...map, bbox: [85.45, 27.7, 85.46, 27.71], clusters: [] },
    });
    expect(screen.getByText(/km east of Kathmandu|km east of Lalitpur|km north-east of Lalitpur/)).toBeTruthy();
  });

  it("keeps a town name off the markers", () => {
    const frame = mapFrame([32.0, 39.0, 34.0, 41.0]);
    const [x, y] = frame.at(32.862, 39.929);
    expect(placeLabels(frame, [], 2.5).map((p) => p.key)).toContain("ankara");
    // Under a marker, the name moves clear of it: it does not vanish.
    const moved = placeLabels(frame, [[x, y]], 2.5).find((p) => p.key === "ankara");
    expect(moved && Math.abs(moved.lift)).toBeGreaterThanOrEqual(30);
  });

  it("moves focus to the results after an area is opened", () => {
    window.location.hash = "#results";
    const results = document.createElement("div");
    results.id = "results";
    results.tabIndex = -1;
    document.body.appendChild(results);
    draw({ narrowed: true });
    expect(document.activeElement).toBe(results);
    results.remove();
  });
});

describe("type labels", () => {
  it("reads class names, any alphabet and all capitals the same way", () => {
    expect(humanize("KüçükÇeşme")).toBe("Küçük Çeşme");
    expect(humanize("PAGODA_STYLE")).toBe("Pagoda style");
    expect(humanize("DhungeDhara")).toBe("Dhunge Dhara");
  });

  it("does not list a class a second time under another spelling", () => {
    const groups = filterGroups({ q: "", page: 1 }, {
      countries: [],
      facets: {
        place: [],
        period: [],
        type: [{ value: "Rest House", count: 2 }],
        typeTree: [{ value: "RestHouse", label: "Rest house", parent: "", count: 2 }],
      },
    } as unknown as BrowseResult);
    expect(groups.find((g) => g.key === "type")?.items.map((i) => i.label)).toEqual(["Rest house"]);
  });
});
