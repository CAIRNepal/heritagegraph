// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", async () => (await import("@/components/moderation/__tests__/testkit")).nextIntlMock());
// Next.js keeps useSearchParams in step with the History API; do the same here.
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (changed) => {
          const id = setInterval(changed, 1);
          return () => clearInterval(id);
        },
        () => window.location.search,
      ),
    ),
}));

import { ListPager } from "@/components/list-pager";
import { useListState } from "@/hooks/use-list-state";

const tick = () => act(() => new Promise((r) => setTimeout(r, 10)));

beforeEach(() => window.history.replaceState(null, "", "/list"));
afterEach(cleanup);

describe("ListPager", () => {
  it("shows the range from the server total and moves between pages", () => {
    const onPage = vi.fn();
    render(<ListPager page={2} pageSize={20} total={1040} onPage={onPage} onPageSize={vi.fn()} />);
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "21–40 of 1,040")).toBeTruthy();
    expect(screen.getByRole("button", { name: /page 2$/i }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    fireEvent.click(screen.getByRole("button", { name: /previous/i }));
    expect(onPage.mock.calls.map((c) => c[0])).toEqual([3, 1]);
  });

  it("renders nothing for a list that fits on the smallest page", () => {
    const { container } = render(<ListPager page={1} pageSize={20} total={9} onPage={vi.fn()} onPageSize={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("goes to the last page when the current one no longer exists", () => {
    const onPage = vi.fn();
    render(<ListPager page={9} pageSize={20} total={45} onPage={onPage} />);
    expect(onPage).toHaveBeenCalledWith(3, { replace: true });
  });
});

describe("useListState", () => {
  it("keeps the page in the URL and drops it when a filter changes", async () => {
    window.history.replaceState(null, "", "/list?keep=1&page=4");
    const { result } = renderHook(() => useListState({ filters: { q: "" } }));
    expect(result.current.page).toBe(4);
    act(() => result.current.setPage(5));
    await tick();
    expect(result.current.page).toBe(5);
    act(() => result.current.setFilters({ q: "hammam" }));
    await tick();
    expect(window.location.search).toBe("?keep=1&q=hammam");
    expect(result.current.page).toBe(1);
  });

  it("keeps two lists on one page apart and ignores a size that is not offered", () => {
    window.history.replaceState(null, "", "/list?a_page=2&a_size=9999");
    const a = renderHook(() => useListState({ prefix: "a" }));
    const b = renderHook(() => useListState({ prefix: "b" }));
    expect([a.result.current.page, a.result.current.pageSize, b.result.current.page]).toEqual([2, 20, 1]);
  });
});
