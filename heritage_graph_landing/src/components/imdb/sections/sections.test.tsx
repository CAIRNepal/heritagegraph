// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import type { MediaItem } from "@/lib/heritage-record";

import { GallerySection } from "./GallerySection";
import { ThenAndNow } from "./ThenAndNow";
import { TimelineSection } from "./TimelineSection";
import { ViewerPlaceholders } from "./ViewerPlaceholders";

afterEach(cleanup);

const img = (n: number): MediaItem => ({
  id: `m${n}`,
  kind: "image",
  caption: `Caption ${n}`,
  alt: `Alt ${n}`,
  credit: `Credit ${n}`,
  licence: "CC BY 4.0",
});
const items = [1, 2, 3, 4, 5, 6, 7].map(img);

describe("GallerySection", () => {
  it("shows credit and licence for each visible image and a +N more tile", () => {
    render(<GallerySection items={items} name="Temple" limit={5} />);
    expect(screen.getAllByText(/CC BY 4.0/)).toHaveLength(5);
    expect(screen.getByText("+2 more")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Alt 1" })).toBeTruthy();
  });

  it("opens a lightbox with credit, navigates by arrow keys, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    render(<GallerySection items={items} name="Temple" limit={5} />);
    const opener = screen.getByRole("button", { name: "Open Caption 2" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Credit: Credit 2 · Licence: CC BY 4.0");
    expect(document.activeElement?.textContent).toBe("Close");

    await user.keyboard("{ArrowRight}");
    expect(dialog.textContent).toContain("Credit 3");
    await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    expect(dialog.textContent).toContain("Credit 7");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("can reach every image via the +N tile, not just the visible ones", async () => {
    const user = userEvent.setup();
    render(<GallerySection items={items} name="Temple" limit={5} />);
    await user.click(screen.getByRole("button", { name: /and 2 more images/ }));
    expect(screen.getByRole("dialog").textContent).toContain("5 / 7");
  });
});

describe("TimelineSection", () => {
  const eras = [
    { label: "Origin", events: [{ title: "Built", summary: "s", date: "1697" }] },
    { label: "Empty", events: [] },
    { label: "Restoration", events: [{ title: "Rebuilt", summary: "s", date: "1934" }] },
  ];

  it("shows one era at a time and skips empty eras", async () => {
    const user = userEvent.setup();
    render(<TimelineSection eras={eras} />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByText("Built")).toBeTruthy();
    expect(screen.queryByText("Rebuilt")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Restoration" }));
    expect(screen.getByText("Rebuilt")).toBeTruthy();
  });

  it("moves between era tabs with arrow keys", async () => {
    const user = userEvent.setup();
    render(<TimelineSection eras={eras} />);
    screen.getByRole("tab", { name: "Origin" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Restoration" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("ThenAndNow", () => {
  it("exposes a labelled slider that updates and shows credit for both images", () => {
    render(<ThenAndNow data={{ caption: "Before the quake.", before: img(1), after: img(2) }} name="Temple" />);
    const slider = screen.getByRole("slider", { name: "Compare then and now" }) as HTMLInputElement;
    expect(slider.value).toBe("50");
    fireEvent.change(slider, { target: { value: "80" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("80% then");
    expect(screen.getByText(/Then: Credit 1/)).toBeTruthy();
    expect(screen.getByText(/Now: Credit 2/)).toBeTruthy();
  });
});

describe("ViewerPlaceholders", () => {
  it("labels 3D and deep-zoom viewers as coming soon", () => {
    render(<ViewerPlaceholders models={[{ ...img(1), kind: "3d" }]} />);
    expect(screen.getByText("3D viewer coming soon")).toBeTruthy();
    expect(screen.getByText("Deep-zoom viewer coming soon")).toBeTruthy();
  });
});
