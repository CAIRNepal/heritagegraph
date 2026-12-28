// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn(), push: vi.fn() }));
const roles = vi.hoisted(() => ({ isReviewer: true, isLoading: false, error: null as string | null }));
const session = vi.hoisted(() => ({ data: { accessToken: "tok-123" }, status: "authenticated" }));

vi.mock("next-auth/react", () => ({ useSession: () => session }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/review",
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/hooks/use-user-roles", () => ({ useUserRoles: () => roles }));

import { ReviewWorkspace } from "../review-workspace";

const row = (n: number, over: Record<string, unknown> = {}) => ({
  entity_id: `id-${n}`,
  name: `Record ${n}`,
  category: "other",
  record_type: "Deity",
  status: "pending_review",
  created_at: "2026-12-01T00:00:00Z",
  contributor: { username: "asha", contributor_score: 5 },
  days_in_review: 3,
  flag_count: 0,
  has_conflicts: false,
  ...over,
});

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function serve(list: () => Response) {
  fetchMock.mockImplementation(async (url: string) =>
    String(url).includes("queue_counts")
      ? json({ total: 45, new_claims: 4, conflicts: 1, flagged: 2, expiring: 9 })
      : list(),
  );
}
const listCalls = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes("queue_counts"));

const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <ReviewWorkspace />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  nav.query = "";
  nav.replace.mockReset();
  nav.push.mockReset();
  Object.assign(roles, { isReviewer: true, isLoading: false, error: null });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("ReviewWorkspace", () => {
  it("sends the URL's filters to the API and pages through the queue", async () => {
    nav.query = "queue_type=flagged&search=ganesh&sort=oldest&page=2";
    serve(() => json({ count: 45, results: [row(1)] }));
    show();
    await screen.findByRole("link", { name: "Record 1" });

    const query = new URL(listCalls()[0]).searchParams;
    expect(Object.fromEntries(query)).toEqual({
      queue_type: "flagged",
      search: "ganesh",
      ordering: "created_at",
      page: "2",
      limit: "20",
    });
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(nav.push.mock.calls[0][0]).toContain("page=3");
  });

  it("drops the page when the queue changes", async () => {
    nav.query = "page=3";
    serve(() => json({ count: 45, results: [row(1)] }));
    show();
    fireEvent.click(await screen.findByRole("button", { name: /^Conflicts/ }));
    expect(nav.replace).toHaveBeenCalledWith("/review?queue_type=conflicts", { scroll: false });
  });

  it("steps back when the page is past the end", async () => {
    nav.query = "page=3";
    serve(() => json({ count: 40, results: [] }));
    show();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/review?page=2", { scroll: false }));
    expect(screen.queryByText("Nothing waiting here")).toBeNull();
  });

  it("shows a failure as a failure, not as an empty queue", async () => {
    serve(() => json({ detail: "boom" }, 500));
    show();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Nothing waiting here")).toBeNull();

    serve(() => json({ count: 1, results: [row(1)] }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Record 1" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps blocked records selected and says so", async () => {
    serve(() => json({ count: 2, results: [row(1), row(2)] }));
    const open = vi.fn().mockReturnValueOnce({ opener: window }).mockReturnValue(null);
    vi.stubGlobal("open", open);
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select all on this page" }));
    fireEvent.click(screen.getByRole("button", { name: "Open in tabs" }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("1 selected")).toBeTruthy();
  });

  it("does not ask for the queue when the user is not a reviewer", () => {
    roles.isReviewer = false;
    serve(() => json({ count: 0, results: [] }));
    show();
    expect(screen.getByText("Reviewer Access Required")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
