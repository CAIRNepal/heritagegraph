// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(cleanup);
import { Poster, initialsOf } from "@/components/imdb/Poster";

describe("initialsOf", () => {
  it("takes the first grapheme of the first two words", () => {
    expect(initialsOf("Pashupatinath Temple Complex")).toBe("PT");
  });
  it("keeps Devanagari conjuncts whole", () => {
    expect(initialsOf("क्षेत्र पाल")).toBe("क्षेपा");
  });
  it("copes with empty and emoji names", () => {
    expect(initialsOf("")).toBe("");
    expect(initialsOf("🙏 Namaste")).toBe("🙏N");
  });
});

describe("Poster", () => {
  const image = { id: "1", kind: "image" as const, caption: "", alt: "A temple", credit: "A", licence: "CC", thumbSrc: "https://x/y.jpg" };
  it("falls back to initials when the image fails to load", () => {
    render(<Poster name="Boudhanath Stupa" image={image} />);
    fireEvent.error(screen.getByAltText("A temple"));
    expect(screen.queryByAltText("A temple")).toBeNull();
    expect(screen.getByRole("img", { name: "Boudhanath Stupa" })).toBeTruthy();
  });
});
