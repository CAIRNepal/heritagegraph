// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { RecordRelation } from "@/lib/heritage-record";

import { NeighbourhoodGraph } from "./NeighbourhoodGraph";

const to = (n: number): RecordRelation => ({
  predicate: "invokes_deity",
  label: "Invokes",
  direction: "out",
  target: { name: `Test Deity ${n}`, slug: `hg-deity-${n}`, classLabel: "Deity", category: "deities" },
});

afterEach(cleanup);

describe("the neighbourhood graph", () => {
  it("draws links a pointer can follow, hidden from assistive tech with the list named instead", () => {
    const { container } = render(
      <NeighbourhoodGraph name="Test Festival" relations={[to(1), to(2), to(3), to(4), to(5), to(6)]} related={[]} />,
    );
    const drawings = [...container.querySelectorAll("svg[data-graph]")];
    expect(drawings.length).toBeGreaterThan(0);
    for (const svg of drawings) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.querySelector('a[href="/heritage/hg-deity-1"]')?.getAttribute("tabindex")).toBe("-1");
      expect(svg.textContent).toContain("Invokes");
      expect(svg.textContent).toContain("and 1 more");
    }
    expect(screen.getByText(/listed below/)).toBeTruthy();
  });

  it("draws nothing for a single link, which the list already shows", () => {
    const { container } = render(<NeighbourhoodGraph name="Test" relations={[to(1)]} related={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
