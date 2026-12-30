// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { detail, existingReport, ID, jsonResponse, makeTranslator } from "./testkit";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));
vi.mock("next-intl", () => ({ useTranslations: (ns: string) => makeTranslator(ns) }));

import { ModerationDetail } from "../ModerationDetail";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function load(d: unknown) {
  fetchMock.mockResolvedValueOnce(jsonResponse(d));
}
function postsTo(suffix: string) {
  return fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith(suffix) && init?.method === "POST");
}

describe("ModerationDetail", () => {
  it("shows metadata (escaped), catalog preview and history", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    expect(await screen.findByRole("heading", { name: "Bhaktapur <i>monuments</i>" })).toBeTruthy();
    const preview = screen.getByRole("table", { name: "Records to be published" });
    expect(within(preview).getByText("Indra Jatra")).toBeTruthy();
    expect(within(preview).getByText("Create")).toBeTruthy();
    expect(within(preview).getByText("Update")).toBeTruthy();
    expect(screen.getByText("Uploaded")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download Turtle file" })).toBeTruthy();
  });

  it("enables Approve straight away when no existing records, sending acknowledged_existing false", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    const approve = await screen.findByRole("button", { name: "Approve" });
    expect((approve as HTMLButtonElement).disabled).toBe(false);
    fetchMock.mockResolvedValueOnce(jsonResponse(detail({ status: "IMPORTED" })));
    await userEvent.click(approve);
    await waitFor(() => expect(postsTo("/approve/").length).toBe(1));
    expect(JSON.parse(postsTo("/approve/")[0][1].body)).toEqual({ acknowledged_existing: false });
    expect(await screen.findByText("Approved and published.")).toBeTruthy();
  });

  it("gates Approve on the existing-records acknowledgement checkbox", async () => {
    load(detail({}, existingReport));
    render(<ModerationDetail id={ID} />);
    const approve = (await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement;
    expect(screen.getAllByText("Warning: these records already exist").length).toBeGreaterThan(0);
    expect(approve.disabled).toBe(true);
    const box = screen.getByRole("checkbox", { name: "I understand these existing records will be updated" });
    await userEvent.click(box);
    expect(approve.disabled).toBe(false);
    await userEvent.click(box);
    expect(approve.disabled).toBe(true);
    await userEvent.click(box);
    fetchMock.mockResolvedValueOnce(jsonResponse(detail({ status: "IMPORTED" })));
    await userEvent.click(approve);
    await waitFor(() => expect(postsTo("/approve/").length).toBe(1));
    expect(JSON.parse(postsTo("/approve/")[0][1].body)).toEqual({ acknowledged_existing: true });
  });

  it("requires acknowledgement when the existing-record check could not run", async () => {
    load(detail({}, { existing_check: { ok: false, error: "store down" } }));
    render(<ModerationDetail id={ID} />);
    const approve = (await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(screen.getByText(/could not run when this dataset was validated/)).toBeTruthy();
  });

  it("requires a reason before rejecting", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
    const confirm = screen.getByRole("button", { name: "Confirm rejection" });
    await userEvent.click(confirm);
    expect(screen.getByText("A reason is required to reject a submission.")).toBeTruthy();
    expect(postsTo("/reject/").length).toBe(0);
    const box = screen.getByRole("textbox", { name: /Reason for rejecting/ });
    await userEvent.type(box, "   ");
    await userEvent.click(confirm);
    expect(postsTo("/reject/").length).toBe(0);
    await userEvent.type(box, "Missing licence evidence");
    fetchMock.mockResolvedValueOnce(
      jsonResponse(detail({ status: "REJECTED", rejection_reason: "Missing licence evidence" })),
    );
    await userEvent.click(confirm);
    await waitFor(() => expect(postsTo("/reject/").length).toBe(1));
    expect(JSON.parse(postsTo("/reject/")[0][1].body)).toEqual({ reason: "Missing licence evidence" });
    expect(await screen.findByText("Submission rejected.")).toBeTruthy();
  });

  it("shows the exact self-approval message on a 403", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error: "self_approval", details: "You cannot approve your own submission; another moderator must do it." },
        403,
      ),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("You cannot approve your own submission; another moderator must do it.");
  });

  it("disables Approve and explains when flagged sensitive", async () => {
    load(detail({ contains_sensitive: true }));
    render(<ModerationDetail id={ID} />);
    const approve = (await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(screen.getByText("Flagged as containing sensitive material")).toBeTruthy();
    expect(screen.getByText(/cannot be approved in v1/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the explanation for a 409 sensitive block", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "sensitive_blocked", details: "x" }, 409));
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot be approved in v1");
  });

  it("detects a failed import returned as HTTP 200 and offers Retry", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    const failed = detail({
      status: "IMPORT_FAILED",
      events: [
        {
          id: "e3",
          from_status: "APPROVED",
          to_status: "IMPORT_FAILED",
          actor: null,
          note: "Store refused <b>load</b>",
          created_at: "2026-03-02T10:00:00Z",
        },
      ],
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(failed));
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("heading", { name: "Import failed" })).toBeTruthy();
    expect(screen.getAllByText(/Store refused <b>load<\/b>/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Approved and published.")).toBeNull();
    expect(screen.getByRole("button", { name: "Retry import" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("offers Retry import for a stranded APPROVED submission, with a note", async () => {
    load(detail({ status: "APPROVED" }));
    render(<ModerationDetail id={ID} />);
    expect(await screen.findByRole("heading", { name: "Import not finished" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry import" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("says a large import is running in the background after approval", async () => {
    load(detail());
    render(<ModerationDetail id={ID} />);
    fetchMock.mockResolvedValueOnce(jsonResponse(detail({ status: "APPROVED" })));
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Approved. The import is running in the background.")).toBeTruthy();
    expect(screen.queryByText("Approved and published.")).toBeNull();
  });

  it("retries an import", async () => {
    load(
      detail({
        status: "IMPORT_FAILED",
        events: [
          { id: "e3", from_status: "APPROVED", to_status: "IMPORT_FAILED", actor: null, note: "boom", created_at: "2026-03-02T10:00:00Z" },
        ],
      }),
    );
    render(<ModerationDetail id={ID} />);
    expect((await screen.findAllByText(/boom/)).length).toBeGreaterThan(0);
    fetchMock.mockResolvedValueOnce(jsonResponse(detail({ status: "IMPORTED" })));
    await userEvent.click(screen.getByRole("button", { name: "Retry import" }));
    await waitFor(() => expect(postsTo("/retry-import/").length).toBe(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry import" })).toBeNull());
  });

  it("shows an error when the submission cannot be loaded", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
    render(<ModerationDetail id={ID} />);
    expect(await screen.findByText("Could not load this submission.")).toBeTruthy();
  });
});
