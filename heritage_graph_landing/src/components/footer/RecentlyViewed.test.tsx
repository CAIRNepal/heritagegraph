// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearAll, recordView } from "@/lib/local-store";
import { dummyRecordSource } from "@/data/dummy-record-source";

import { RecentlyViewed } from "./RecentlyViewed";

beforeEach(() => {
  localStorage.clear();
  clearAll();
});
afterEach(cleanup);

describe("RecentlyViewed", () => {
  it("renders nothing when there are no recent views", () => {
    const { container } = render(<RecentlyViewed />);
    expect(container.firstChild).toBeNull();
  });

  it("lists recently viewed records as links and Clear all empties them", async () => {
    const [a, b] = await dummyRecordSource.list({ limit: 2 });
    recordView(a.slug);
    recordView(b.slug);
    render(<RecentlyViewed />);
    const first = await screen.findByRole("link", { name: new RegExp(b.name) });
    expect(first.getAttribute("href")).toBe(`/heritage/${b.slug}`);
    expect(screen.getByRole("link", { name: new RegExp(a.name) })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /clear all/i }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /clear all/i })).toBeNull());
    expect(localStorage.getItem("hg.recent")).toBeNull();
  });

  it("skips slugs that no longer resolve", async () => {
    const [a] = await dummyRecordSource.list({ limit: 1 });
    recordView("gone-record");
    recordView(a.slug);
    render(<RecentlyViewed />);
    await screen.findByRole("link", { name: new RegExp(a.name) });
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
