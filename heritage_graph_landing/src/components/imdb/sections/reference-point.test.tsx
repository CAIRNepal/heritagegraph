// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WhereSection } from "@/components/imdb/sections/WhereSection";
import { distanceMessage, KATHMANDU } from "@/lib/record-insights";
import { makeRecord } from "@/test/fixtures";

afterEach(cleanup);

const at = { lat: KATHMANDU.lat, lng: KATHMANDU.lng };

describe("the Kathmandu reference point", () => {
  it("gives no distance from itself, and one for another record at the same spot", () => {
    expect(distanceMessage(at, "Kathmandu")).toBeUndefined();
    expect(distanceMessage(at, "Test Temple")?.key).toBe("record.insights.inKathmandu");
  });

  it("names a place's pin after the record, not after what contains it", () => {
    render(
      <WhereSection
        record={{ ...makeRecord(), category: "places", name: "Kathmandu", origin: "Test Province", coordinates: at }}
      />,
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Kathmandu");
    expect(screen.getByRole("img").textContent).toBe("Kathmandu");
    expect(screen.queryByText("In Kathmandu")).toBeNull();
  });
});
