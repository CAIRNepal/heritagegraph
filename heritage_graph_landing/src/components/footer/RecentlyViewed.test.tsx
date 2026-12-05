// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearAll, recordView } from "@/lib/local-store";
import { makeCard } from "@/test/fixtures";

const fetchCards = vi.fn();
vi.mock("@/lib/client-records", () => ({ fetchCards: (...a: unknown[]) => fetchCards(...a) }));

import { RecentlyViewed } from "./RecentlyViewed";

const A = makeCard({ id: "Q1", name: "Alpha Temple" });
const B = makeCard({ id: "Q2", name: "Beta Temple" });

beforeEach(() => {
  localStorage.clear();
  clearAll();
  fetchCards.mockReset();
  fetchCards.mockImplementation(async (ids: string[]) => [A, B].filter((c) => ids.includes(c.slug)));
});
afterEach(cleanup);

describe("RecentlyViewed", () => {
  it("renders nothing when there are no recent views, and does not call the server", () => {
    const { container } = render(<RecentlyViewed />);
    expect(container.firstChild).toBeNull();
    expect(fetchCards).not.toHaveBeenCalled();
  });

  it("lists recently viewed records as links, most recent first, and Clear all empties them", async () => {
    recordView("Q1");
    recordView("Q2");
    render(<RecentlyViewed />);
    const first = await screen.findByRole("link", { name: /Beta Temple/ });
    expect(first.getAttribute("href")).toBe("/heritage/Q2");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/heritage/Q2", "/heritage/Q1"]);

    await userEvent.click(screen.getByRole("button", { name: /clear all/i }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /clear all/i })).toBeNull());
    expect(localStorage.getItem("hg.recent")).toBeNull();
  });

  it("skips ids that no longer resolve", async () => {
    recordView("Q404");
    recordView("Q1");
    render(<RecentlyViewed />);
    await screen.findByRole("link", { name: /Alpha Temple/ });
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("shows nothing, rather than an error, when the server cannot be reached", async () => {
    fetchCards.mockRejectedValue(new Error("down"));
    recordView("Q1");
    const { container } = render(<RecentlyViewed />);
    await waitFor(() => expect(fetchCards).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });
});
