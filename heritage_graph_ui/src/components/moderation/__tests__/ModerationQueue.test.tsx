// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { detail, jsonResponse, makeTranslator } from "./testkit";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));
vi.mock("next-intl", () => ({ useTranslations: (ns: string) => makeTranslator(ns) }));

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

const row = (id: string, title: string, status = "PENDING_REVIEW") => ({
  id,
  title,
  institution: "CAIR <b>Nepal</b>",
  contributor: "alice",
  status,
  subject_count: 7,
  triple_count: 40,
  created_at: "2026-03-01T10:00:00Z",
});

describe("ModerationQueue", () => {
  it("shows a loading state first", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<ModerationQueue />);
    expect(screen.getByText("Loading the queue…")).toBeTruthy();
  });

  it("renders rows with links, escaped text and warning markers", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (new URL(url, "http://x").pathname.endsWith("/queue/")) {
        return jsonResponse({
          count: 2,
          results: [row("a1", "Plain set"), row("b2", "Flagged <i>set</i>", "IMPORT_FAILED")],
        });
      }
      if (url.includes("/b2/")) {
        return jsonResponse(
          detail(
            { id: "b2", contains_sensitive: true },
            { existing_subjects: [{ subject: "s", source: "catalog", detail: "" }] },
          ),
        );
      }
      return jsonResponse(detail({ id: "a1" }));
    });
    render(<ModerationQueue />);
    const table = await screen.findByRole("table");
    const link = within(table).getByRole("link", { name: "Plain set" });
    expect(link.getAttribute("href")).toBe("/moderation/a1");
    expect(within(table).getByText("Flagged <i>set</i>")).toBeTruthy();
    expect(within(table).getAllByText("CAIR <b>Nepal</b>").length).toBe(2);
    expect(within(table).getByText("Import failed")).toBeTruthy();
    expect(await within(table).findByText("Warning: flagged sensitive")).toBeTruthy();
    expect(within(table).getByText("Warning: updates existing records")).toBeTruthy();
    expect(within(table).getAllByText("7").length).toBe(2);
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
