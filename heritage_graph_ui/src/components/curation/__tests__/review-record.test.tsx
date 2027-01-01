// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";

const session = vi.hoisted(() => ({ data: { accessToken: "tok" }, status: "authenticated" }));
const roles = vi.hoisted(() => ({
  isReviewer: true,
  isLoading: false,
  error: null,
  isStaff: false,
  reviewerRole: { can_override_confidence: false },
}));
const getOntologyClass = vi.hoisted(() => () => undefined);

vi.mock("next-auth/react", () => ({ useSession: () => ({ ...session, data: { ...session.data } }) }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "r1" }),
  useSearchParams: () => new URLSearchParams("queue_type=flagged"),
}));
vi.mock("@/hooks/use-user-roles", () => ({ useUserRoles: () => roles }));
vi.mock("@/lib/ontology", () => ({ useOntology: () => ({ getOntologyClass }) }));

import { ReviewRecord } from "../review-record";

const base = {
  entity_id: "r1",
  name: "Indra",
  description: "",
  category: "other",
  record_type: "Deity",
  status: "pending_review",
  review_state: "new",
  has_source: true,
  viewer_is_author: false,
  viewer_verdict: null as string | null,
  contributor: { username: "asha" },
  current_revision: null,
  revisions: [],
  activities: [],
  review_decisions: [] as unknown[],
  flags: [] as unknown[],
  contributor_stats: { total_contributions: 1, accepted_contributions: 0, acceptance_rate: 0 },
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const contradiction = {
  id: "f",
  flag_type: "contradiction",
  flagged_by: { username: "ram" },
  reason: "",
  created_at: "2026-12-01T00:00:00Z",
};

let record: Record<string, unknown>;
let decide: () => Response;
let canDecide: { allowed: boolean; code: string; detail: string };
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sent = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes("/decide/"));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};
const tree = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <ReviewRecord />
  </NextIntlClientProvider>
);

beforeEach(() => {
  record = { ...base };
  decide = () => json({}, 201);
  canDecide = { allowed: true, code: "", detail: "" };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    if (url.includes("/decide/")) return decide();
    if (url.includes("/position/")) {
      return json({
        count: 4,
        position: 2,
        previous: null,
        next: { entity_id: "r2", name: "Mine" },
        next_open: { entity_id: "r3", name: "Ganesh" },
      });
    }
    if (url.includes("/reasons/")) return json([]);
    if (url.includes("/review-support/")) {
      return json({
        pending: true,
        accepted: false,
        declaration: null,
        can_decide: canDecide,
        blind: { first_review_hidden: false, approvals_count: 0 },
        settlement: null,
        escalations: [],
        following: false,
      });
    }
    if (url.includes("/review-aids/")) return json({ show: false });
    if (url.includes("/oral-accounts/")) return json({ full: true, results: [] });
    return json(record);
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("ReviewRecord", () => {
  it("offers no decision to a reviewer who declared an interest", async () => {
    canDecide = { allowed: false, code: "declared_interest", detail: "" };
    render(tree());
    expect(await screen.findByText(/You declared an interest in this record/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit decision" })).toBeNull();
  });

  it("says a rejection against an approval is waiting for a curator", async () => {
    record = { ...base, viewer_verdict: "reject" };
    render(tree());
    expect(await screen.findByRole("heading", { name: "Waiting for an expert curator" })).toBeTruthy();
  });

  it("asks for what is missing, then saves and offers the next record in the queue", async () => {
    render(tree());
    fireEvent.click(await screen.findByRole("radio", { name: /^Request changes/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit decision" }));
    expect(screen.getByText("Tell the contributor what to change.")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();

    fireEvent.change(screen.getByRole("textbox", { name: /Feedback/ }), { target: { value: "Add a page." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit decision" }));
    record = { ...base, viewer_verdict: "request_changes", status: "pending_revision" };
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Submit decision")!);

    const heading = await screen.findByRole("heading", { name: "Sent back" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(sent()).toMatchObject({ verdict: "request_changes", feedback: "Add a page." });
    expect(screen.getByRole("link", { name: /^Next record\s*Ganesh/ }).getAttribute("href")).toBe(
      "/curation/review/r3?queue_type=flagged",
    );
  });

  it("asks about a contradiction only when the decision settles it", async () => {
    record = { ...base, flags: [contradiction] };
    render(tree());
    fireEvent.click(await screen.findByRole("radio", { name: /^Escalate/ }));
    expect(screen.queryByRole("combobox", { name: /claims relate/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Accept" }));
    expect(screen.getByRole("combobox", { name: /claims relate/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit decision" }));
    expect(screen.getByText("Say how the two claims relate.")).toBeTruthy();
  });

  it("offers only escalation on the reviewer's own record", async () => {
    record = { ...base, viewer_is_author: true };
    render(tree());
    const accept = await screen.findByRole("radio", { name: "Accept" });
    expect((accept as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("radio", { name: /^Reject/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("radio", { name: /^Request changes/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("radio", { name: /^Accept with edits/ })).toBeNull();
    expect((screen.getByRole("radio", { name: /^Escalate/ }) as HTMLInputElement).disabled).toBe(false);
  });

  it("shows the outcome of a decided record, and still lets a curator withdraw it", async () => {
    record = { ...base, status: "accepted", review_state: null };
    render(tree());
    expect(await screen.findByRole("heading", { name: "Published" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change this decision" }));
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: /^Withdraw/ })).toBeTruthy();
  });

  it("shows the outcome when someone else decided first", async () => {
    render(tree());
    fireEvent.click(await screen.findByRole("radio", { name: /^Escalate/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit decision" }));
    decide = () => json({ error: "already been decided" }, 409);
    record = { ...base, status: "accepted", review_state: null };
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Submit decision")!);
    expect(await screen.findByRole("heading", { name: "Published" })).toBeTruthy();
  });

  it("does not reload when the session object is replaced", async () => {
    const view = render(tree());
    await screen.findByRole("heading", { name: "Indra" });
    const reads = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/review-workspace/")).length;
    const calls = reads();
    view.rerender(tree());
    expect(reads()).toBe(calls);
    expect(screen.getByRole("heading", { name: "Indra" })).toBeTruthy();
  });
});
