// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { detail, jsonResponse } from "./testkit";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));
vi.mock("next-intl", async () => (await import("./testkit")).nextIntlMock());

import { ModerationQueue } from "../ModerationQueue";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Row = Record<string, unknown> & { id: string };
const row = (id: string, title: string, over: Record<string, unknown> = {}): Row => ({
  id,
  title,
  institution: "CAIR <b>Nepal</b>",
  contributor: "alice",
  status: "PENDING_REVIEW",
  subject_count: 7,
  triple_count: 40,
  created_at: "2026-03-01T10:00:00Z",
  contains_sensitive: false,
  is_own: false,
  existing_count: 0,
  needs_acknowledgement: false,
  ...over,
});

/** A queue that pages like the API and answers approvals from `answers` (default: published). */
function serve(rows: Row[], answers: Record<string, () => unknown> = {}) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://x");
    if (init?.method === "POST") {
      const id = u.pathname.split("/").at(-3) as string;
      return answers[id]?.() ?? jsonResponse(detail({ id, status: "IMPORTED" }));
    }
    const offset = Number(u.searchParams.get("offset") ?? 0);
    const limit = Number(u.searchParams.get("limit") ?? 20);
    return jsonResponse({ count: rows.length, results: rows.slice(offset, offset + limit) });
  });
}
const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([url, init]) => [new URL(url, "http://x").pathname.split("/").slice(-3, -1).join("/"), JSON.parse(init.body)]);

const box = (name: string | RegExp) => screen.getByRole("checkbox", { name });
const openConfirm = () => {
  fireEvent.click(screen.getByRole("button", { name: "Approve and import" }));
  return within(screen.getByRole("alertdialog"));
};

describe("ModerationQueue", () => {
  it("shows a loading state first", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<ModerationQueue />);
    expect(screen.getByText("Loading the queue…")).toBeTruthy();
  });

  it("renders links, escaped text and warnings without fetching each submission", async () => {
    serve([
      row("a1", "Plain set"),
      row("b2", "Flagged <i>set</i>", {
        status: "IMPORT_FAILED",
        contains_sensitive: true,
        existing_count: 3,
        needs_acknowledgement: true,
      }),
    ]);
    render(<ModerationQueue />);
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("link", { name: "Plain set" }).getAttribute("href")).toBe("/moderation/a1");
    expect(within(table).getByText("Flagged <i>set</i>")).toBeTruthy();
    expect(within(table).getAllByText("CAIR <b>Nepal</b>").length).toBe(2);
    expect(within(table).getAllByText("Import failed").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Flagged sensitive").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Updates 3 existing records").length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not let a moderator select what they cannot approve", async () => {
    serve([
      row("a1", "Mine", { is_own: true }),
      row("b2", "Secret", { contains_sensitive: true }),
      row("c3", "Running", { status: "APPROVED" }),
      row("d4", "Open"),
    ]);
    render(<ModerationQueue />);
    await screen.findByRole("table");
    for (const name of [/Mine/, /Secret/, /Running/]) expect((box(name) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Another moderator must approve it/)).toBeTruthy();
    fireEvent.click(box("Select all on this page"));
    expect(screen.getByText("1 dataset selected")).toBeTruthy();
  });

  it("selects across all pages and approves one at a time", async () => {
    serve(Array.from({ length: 25 }, (_, i) => row(`s${i}`, `Set ${i}`)));
    render(<ModerationQueue />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("checkbox").length).toBe(21); // 20 rows and the header
    fireEvent.click(screen.getByRole("button", { name: "Select all that can be approved" }));
    expect(await screen.findByText("25 datasets selected")).toBeTruthy();
    const dialog = openConfirm();
    expect(dialog.getByText(/175 records will be published/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Approve and import" }));
    expect(await screen.findByText("25 datasets approved")).toBeTruthy();
    expect(posts().length).toBe(25);
    expect(posts()[0]).toEqual(["s0/approve", { acknowledged_existing: false }]);
    expect(screen.queryByText(/datasets selected/)).toBeNull();
  });

  it("requires the acknowledgement and retries failed imports", async () => {
    serve([
      row("a1", "Updates", { existing_count: 2, needs_acknowledgement: true }),
      row("b2", "Failed before", { status: "IMPORT_FAILED" }),
    ]);
    render(<ModerationQueue />);
    await screen.findByRole("table");
    fireEvent.click(box("Select all on this page"));
    const dialog = openConfirm();
    const go = dialog.getByRole("button", { name: "Approve and import" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(dialog.getByRole("checkbox"));
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    expect(await screen.findByText("2 datasets approved")).toBeTruthy();
    expect(posts()).toEqual([
      ["a1/approve", { acknowledged_existing: true }],
      ["b2/retry-import", {}],
    ]);
  });

  it("carries on after a refusal and reports each outcome", async () => {
    serve([row("a1", "Refused"), row("b2", "Broken import"), row("c3", "Large"), row("d4", "Fine")], {
      a1: () => jsonResponse({ error: "invalid_transition", details: "" }, 409),
      b2: () => jsonResponse(detail({ id: "b2", status: "IMPORT_FAILED" })),
      c3: () => jsonResponse(detail({ id: "c3", status: "APPROVED" })),
    });
    render(<ModerationQueue />);
    await screen.findByRole("table");
    fireEvent.click(box("Select all on this page"));
    fireEvent.click(openConfirm().getByRole("button", { name: "Approve and import" }));
    expect(await screen.findByText("2 datasets approved")).toBeTruthy();
    expect(screen.getByText("1 is published.")).toBeTruthy();
    expect(screen.getByText("1 is being imported in the background.")).toBeTruthy();
    expect(screen.getByText(/no longer in a state/)).toBeTruthy();
    expect(screen.getByText(/the import failed\. Open it/)).toBeTruthy();
    expect(screen.getByText("2 datasets selected")).toBeTruthy();
  });

  it("stops when the session has expired and keeps the rest selected", async () => {
    serve([row("a1", "One"), row("b2", "Two"), row("c3", "Three")], { a1: () => jsonResponse({}, 401) });
    render(<ModerationQueue />);
    await screen.findByRole("table");
    fireEvent.click(box("Select all on this page"));
    fireEvent.click(openConfirm().getByRole("button", { name: "Approve and import" }));
    expect(await screen.findByText(/Your session has expired/)).toBeTruthy();
    expect(screen.getByText("2 were not tried and are still selected.")).toBeTruthy();
    expect(posts().length).toBe(1);
    await waitFor(() => expect(screen.getByText("3 datasets selected")).toBeTruthy());
  });

  it("shows the empty state", async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    render(<ModerationQueue />);
    expect(await screen.findByText("Nothing is waiting for review.")).toBeTruthy();
  });

  it("shows an error state", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 500));
    render(<ModerationQueue />);
    expect(await screen.findByText("Could not load the moderation queue.")).toBeTruthy();
  });
});
