// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { toRelated } from "@/lib/catalog-mapping";
import { apiCard } from "@/test/fixtures";

import { RelatedBecause } from "./RelatedBecause";

afterEach(cleanup);

describe("related records", () => {
  it("names what each shares, linked, outside the card link", () => {
    const records = [
      toRelated({
        ...apiCard({ id: "hg-structure-2", name: "Test Neighbour" }),
        because: [{ kind: "deity", id: "hg-deity-1", name: "Test Deity" }],
      }),
    ];
    render(<RelatedBecause records={records} />);
    expect(screen.getByRole("link", { name: /Test Neighbour/ }).getAttribute("href")).toBe("/heritage/hg-structure-2");
    const shared = screen.getByRole("link", { name: "Test Deity" });
    expect(shared.getAttribute("href")).toBe("/heritage/hg-deity-1");
    expect(shared.closest("li")!.textContent).toContain("Same deity");
    expect(shared.parentElement!.closest("a")).toBeNull();
  });

  it("renders nothing without records", () => {
    const { container } = render(<RelatedBecause records={[]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("a shared record's link", () => {
  it("is at least 24 px tall", () => {
    render(
      <RelatedBecause
        records={[
          toRelated({
            ...apiCard({ id: "hg-structure-2", name: "Test Neighbour" }),
            because: [{ kind: "deity", id: "hg-deity-1", name: "Test Deity" }],
          }),
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Test Deity" }).className).toContain("min-h-6");
  });
});
