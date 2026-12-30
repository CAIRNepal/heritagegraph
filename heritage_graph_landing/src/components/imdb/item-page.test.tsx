// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Footer } from "@/components/Footer";
import { TitlePage } from "@/components/imdb/TitlePage";
import { toRecord } from "@/lib/catalog-mapping";
import { apiManuscript, apiObject } from "@/test/item-fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => {} }) }));
vi.mock("@/components/imdb/RecordActions", () => ({ RecordActions: () => null }));
vi.mock("@/components/footer/RecentlyViewed", () => ({ RecentlyViewed: () => null }));

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
afterEach(cleanup);

describe("a manuscript page", () => {
  it("shows keeper, both datings, the holder's link and the record's licence", () => {
    const record = toRecord(apiManuscript());
    render(
      <>
        <TitlePage record={record} picks={[]} />
        <Footer />
      </>,
    );
    expect(screen.getAllByText("Test Archive").length).toBeGreaterThan(0);
    expect(screen.getByText("As the source words it: NS 836")).toBeTruthy();
    const holder = screen.getAllByRole("link", { name: /View the original record/ });
    expect(holder[0].getAttribute("href")).toBe("https://catalogue.example.org/T-12-34");
    expect(holder[0].textContent).toContain("catalogue.example.org");
    // About, Sources and the footer all name it.
    expect(screen.getAllByRole("link", { name: "CC0 1.0" })).toHaveLength(3);
    expect(document.body.textContent).not.toContain("CC BY 4.0");
    expect(screen.queryByText("Add a photograph")).toBeNull();
  });

  it("keeps the usual licence wording when the record names none", () => {
    render(
      <>
        <TitlePage record={toRecord(apiObject())} picks={[]} />
        <Footer />
      </>,
    );
    expect(document.body.textContent).toContain("Each record names the licence of its data");
    expect(screen.queryByRole("link", { name: /View the original record/ })).toBeNull();
  });
});
