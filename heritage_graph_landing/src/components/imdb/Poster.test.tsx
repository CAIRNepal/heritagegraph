// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Poster } from "@/components/imdb/Poster";

afterEach(cleanup);

const image = {
  id: "1",
  kind: "image" as const,
  caption: "",
  alt: "A temple",
  credit: "A",
  licence: "CC",
  thumbSrc: "https://x/y.jpg",
};

function tileName(container: HTMLElement) {
  return container.querySelector('[data-slot="name-tile-name"]')?.textContent;
}

describe("Poster without a photograph", () => {
  it("shows the record's whole name, not initials", () => {
    const { container } = render(<Poster name="Agni (fire deity)" category="deities" />);
    expect(tileName(container)).toBe("Agni (fire deity)");
    expect(container.textContent).not.toContain("A(");
    expect(screen.getByRole("img", { name: "Agni (fire deity)" })).toBeTruthy();
  });

  it("keeps Devanagari names intact", () => {
    const { container } = render(<Poster name="क्षेत्र पाल" />);
    expect(tileName(container)).toBe("क्षेत्र पाल");
  });

  it("draws the category's icon, or a generic one without a category", () => {
    const { container } = render(<Poster name="Pashupatinath" category="monuments" />);
    const icon = container.querySelector('[data-slot="name-tile"] svg');
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    const generic = render(<Poster name="Unknown" />);
    expect(generic.container.querySelector('[data-slot="name-tile"] svg')).toBeTruthy();
  });

  it("hides the name text on tiles too small to read it, via a container query", () => {
    const { container } = render(<Poster name="Boudhanath Stupa" className="size-10" />);
    const name = container.querySelector('[data-slot="name-tile-name"]');
    expect(name?.className).toContain("hidden");
    expect(name?.className).toContain("@min-[6rem]:line-clamp-3");
    expect(container.querySelector('[data-slot="name-tile"]')?.className).toContain("@container");
  });
});

describe("Poster with a photograph", () => {
  it("renders the image", () => {
    render(<Poster name="Boudhanath Stupa" image={image} />);
    expect(screen.getByAltText("A temple")).toBeTruthy();
  });

  it("falls back to the name tile when the image fails to load", () => {
    const { container } = render(<Poster name="Boudhanath Stupa" image={image} category="monuments" />);
    fireEvent.error(screen.getByAltText("A temple"));
    expect(screen.queryByAltText("A temple")).toBeNull();
    expect(screen.getByRole("img", { name: "Boudhanath Stupa" })).toBeTruthy();
    expect(tileName(container)).toBe("Boudhanath Stupa");
  });
});
