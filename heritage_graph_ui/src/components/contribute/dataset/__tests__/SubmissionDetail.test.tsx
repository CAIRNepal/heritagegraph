// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));

vi.mock("next-intl", async () => (await import("@/components/moderation/__tests__/testkit")).nextIntlMock());

import { SubmissionDetail } from "../SubmissionDetail";

const fetchMock = vi.fn();

/** Records the upload request: the form sends it with XMLHttpRequest, not fetch. */
class FakeXHR {
  static sent: FakeXHR[] = [];
  method = "";
  url = "";
  body: FormData | null = null;
  upload = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = "";
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  send(body: FormData) {
    this.body = body;
    FakeXHR.sent.push(this);
  }
}

beforeEach(() => {
  FakeXHR.sent = [];
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "11111111-1111-1111-1111-111111111111";
const BY = "https://creativecommons.org/licenses/by/4.0/";

const detail = (status: string, extra: Record<string, unknown> = {}) => ({
  id: ID,
  title: "Bhaktapur <i>monuments</i>",
  description: "Inventory",
  institution: "CAIR-Nepal",
  licence: BY,
  rights_statement: "",
  contains_sensitive: false,
  status,
  created_at: "2026-03-01T10:00:00Z",
  rejection_reason: "",
  graph_iri: "",
  resubmission_of: null,
  validation_report: {
    conforms: status !== "VALIDATION_FAILED",
    parse: { ok: true, error: null, line: null },
    counts: { triples: 10, subjects: 2 },
    shacl: { violations: [] },
    namespace_errors: [],
    existing_subjects: [],
    catalog_preview: [],
    generated_at: null,
  },
  events: [
    { id: "e1", from_status: "", to_status: "SUBMITTED", actor: null, note: "Uploaded", created_at: "2026-03-01T10:00:00Z" },
    {
      id: "e2",
      from_status: "SUBMITTED",
      to_status: status,
      actor: "moderator1",
      note: "Needs <script>x</script> work",
      created_at: "2026-03-02T10:00:00Z",
    },
  ],
  ...extra,
});

function respond(body: unknown) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
}

describe("SubmissionDetail", () => {
  it("renders escaped metadata, status, events with actor and note, and the rejection reason", async () => {
    respond(detail("REJECTED", { rejection_reason: "Out of <scope>" }));
    const { container } = render(<SubmissionDetail id={ID} />);
    expect(await screen.findByText("Bhaktapur <i>monuments</i>")).toBeTruthy();
    expect(container.querySelector("i")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
    expect(screen.getByText(/moderator1/)).toBeTruthy();
    expect(screen.getByText(/Needs <script>x<\/script> work/)).toBeTruthy();
    expect(screen.getByText("Out of <scope>")).toBeTruthy();
    expect(screen.getByRole("button", { name: /download original/i })).toBeTruthy();
  });

  it.each(["VALIDATION_FAILED", "REJECTED"])("offers Upload corrected file for %s", async (status) => {
    respond(detail(status));
    render(<SubmissionDetail id={ID} />);
    expect(await screen.findByRole("button", { name: /upload corrected file/i })).toBeTruthy();
  });

  it.each(["SUBMITTED", "PENDING_REVIEW", "APPROVED", "IMPORTED", "IMPORT_FAILED"])(
    "does not offer Upload corrected file for %s",
    async (status) => {
      respond(detail(status));
      render(<SubmissionDetail id={ID} />);
      await screen.findByText("Bhaktapur <i>monuments</i>");
      expect(screen.queryByRole("button", { name: /upload corrected file/i })).toBeNull();
    },
  );

  it("shows a plain Published note once imported", async () => {
    respond(detail("IMPORTED", { graph_iri: "urn:x" }));
    render(<SubmissionDetail id={ID} />);
    expect(await screen.findByText(/has been published/i)).toBeTruthy();
  });

  it("opens the form prefilled and posts resubmission_of with the old metadata", async () => {
    respond(detail("VALIDATION_FAILED"));
    render(<SubmissionDetail id={ID} />);
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole("button", { name: /upload corrected file/i }));

    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Bhaktapur <i>monuments</i>");
    expect((screen.getByLabelText(/^Institution/) as HTMLInputElement).value).toBe("CAIR-Nepal");
    expect((screen.getByLabelText(/^Licence/) as HTMLSelectElement).value).toBe(BY);

    await user.upload(screen.getByLabelText(/Turtle file/), new File(["@prefix : <x> ."], "fixed.ttl"));
    await user.click(screen.getByRole("button", { name: /upload dataset/i }));

    await waitFor(() => expect(FakeXHR.sent).toHaveLength(1));
    const [xhr] = FakeXHR.sent;
    expect(xhr.url).toMatch(/dataset-submissions\/$/);
    expect(xhr.method).toBe("POST");
    expect((xhr.body as FormData).get("resubmission_of")).toBe(ID);
  });

  it("shows an error when the submission cannot be loaded", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 404 }));
    render(<SubmissionDetail id={ID} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not load/i);
  });

  it("says a background-validated file is being checked, hides the empty report, and refreshes", async () => {
    respond({ ...detail("SUBMITTED"), validation_report: {} });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<SubmissionDetail id={ID} />);
      expect(await screen.findByText(/This file is being checked/)).toBeTruthy();
      expect(screen.queryByRole("region", { name: "Validation report" })).toBeNull();

      respond(detail("PENDING_REVIEW"));
      await act(() => vi.advanceTimersByTimeAsync(3000));
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(screen.queryByText(/This file is being checked/)).toBeNull());
    expect(screen.getByRole("region", { name: "Validation report" })).toBeTruthy();
  });
});
