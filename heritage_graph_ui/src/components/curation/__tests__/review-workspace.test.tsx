// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn(), push: vi.fn() }));
const roles = vi.hoisted(() => ({ isReviewer: true, isLoading: false, error: null as string | null }));
const getOntologyClass = vi.hoisted(() => () => undefined);
const session = vi.hoisted(() => ({ data: { accessToken: "tok-123" }, status: "authenticated" }));

vi.mock("next-auth/react", () => ({ useSession: () => session }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/review",
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/hooks/use-user-roles", () => ({ useUserRoles: () => roles }));
vi.mock("@/lib/ontology", () => ({ useOntology: () => ({ getOntologyClass }) }));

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

const record = (id: string) => ({
  ...row(1),
  entity_id: id,
  name: id.replace("id-", "Record "),
  description: "",
  current_revision: null,
  revisions: [],
  activities: [],
  review_decisions: [],
  flags: [{ id: "f", flag_type: "contradiction", flagged_by: { username: "ram" }, reason: "Two dates", created_at: "2026-12-01T00:00:00Z" }],
  contributor_stats: { total_contributions: 4, accepted_contributions: 1, acceptance_rate: 25 },
  has_source: false,
});

let wide = false;
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function serve(list: () => Response) {
  fetchMock.mockImplementation(async (url: string) => {
    const detail = /review-workspace\/([^/]+)\//.exec(String(url));
    if (detail) return json(record(detail[1]));
    if (String(url).includes("/review-support/assigned/")) return json({ escalated: [], to_settle: [] });
    if (String(url).includes("reviewer-dashboard")) return json({ resolved_this_week: 3 });
    return String(url).includes("queue_counts")
      ? json({ total: 45, new_claims: 4, conflicts: 1, flagged: 2, expiring: 9 })
      : list();
  });
}
const listCalls = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/review-queue/?"));

const tree = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <ReviewWorkspace />
  </NextIntlClientProvider>
);
const show = () => render(tree());

beforeEach(() => {
  nav.query = "";
  nav.replace.mockReset();
  nav.push.mockReset();
  Object.assign(roles, { isReviewer: true, isLoading: false, error: null });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  Element.prototype.scrollIntoView = vi.fn();
  wide = false;
  window.localStorage.clear();
  window.history.replaceState(null, "", "/review");
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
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

  it("moves, selects and opens from the keyboard, keeping the filters", async () => {
    nav.query = "queue_type=flagged";
    serve(() => json({ count: 2, results: [row(1), row(2)] }));
    show();
    await screen.findByRole("link", { name: "Record 1" });

    fireEvent.keyDown(document.body, { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Record 1" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Record 2" }));
    fireEvent.keyDown(document.activeElement!, { key: "x" });
    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/curation/review/id-2?queue_type=flagged");

    fireEvent.keyDown(document.body, { key: "/" });
    const search = screen.getByRole("textbox");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "x" });
    fireEvent.keyDown(document.body, { key: "x", ctrlKey: true });
    expect(screen.getByText("1 selected")).toBeTruthy();
  });

  it("lists the shortcuts on ? and can switch them off", async () => {
    serve(() => json({ count: 1, results: [row(1)] }));
    show();
    await screen.findByRole("link", { name: "Record 1" });
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    fireEvent.click(await screen.findByRole("switch"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(document.body, { key: "x" });
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("previews the selected record on a wide screen and puts it in the URL", async () => {
    wide = true;
    serve(() => json({ count: 2, results: [row(1), row(2)] }));
    const view = show();
    const pane = await screen.findByRole("region", { name: "Selected record" });
    expect(pane.textContent).toContain("Record 1");
    expect(await screen.findByText("Two dates")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Record 2" }));
    expect(window.location.search).toBe("?record=id-2");
    nav.query = "record=id-2";
    view.rerender(tree());
    const open = await screen.findByRole("link", { name: "Review" });
    expect(open.getAttribute("href")).toBe("/curation/review/id-2?queue_type=all");
    expect(screen.getByRole("link", { name: "Record 2" }).getAttribute("aria-current")).toBe("true");
  });

  it("returns to the record the reviewer came from", async () => {
    nav.query = "record=id-2";
    serve(() => json({ count: 2, results: [row(1), row(2)] }));
    show();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Record 2" })));
  });

  it("drops the selection when the view changes", async () => {
    serve(() => json({ count: 45, results: [row(1)] }));
    const view = show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Record 1" }));
    expect(screen.getByText("1 selected")).toBeTruthy();
    nav.query = "page=2";
    view.rerender(tree());
    await waitFor(() => expect(screen.queryByText("1 selected")).toBeNull());
  });

  it("marks records that are not this reviewer's to decide", async () => {
    serve(() =>
      json({
        count: 3,
        results: [
          row(1, { viewer_is_author: true }),
          row(2, { viewer_verdict: "escalate" }),
          row(3, { review_state: "waiting_on_contributor", has_source: false }),
        ],
      }),
    );
    show();
    for (const text of ["You submitted this", "You escalated this", "Waiting on contributor", "No source"]) {
      expect(await screen.findByText(text)).toBeTruthy();
    }
  });
});
