// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import type { MyWorkItem, MyWorkPage } from "@/lib/types/contribution";

const mocks = vi.hoisted(() => ({
  intents: [
    { registryKey: "entity", hubCategory: "general", route: "/contribute/cultural-entity", emoji: "x", shortDescription: "Fits nothing else", description: "", difficulty: "beginner" },
    { registryKey: "structure", hubCategory: "tangible", route: "/contribute/structure", emoji: "x", shortDescription: "Stupas and rest houses", description: "", difficulty: "beginner" },
    { registryKey: "deity", hubCategory: "conceptual", route: "/contribute/deity", emoji: "x", shortDescription: "Hindu, Buddhist, or shared", description: "", difficulty: "beginner" },
    { registryKey: "person", hubCategory: "social", route: "/contribute/person", emoji: "x", shortDescription: "Kings and artisans", description: "", difficulty: "beginner" },
    { registryKey: "entity_proposal", hubCategory: "social", route: "/contribute/entity-proposal", emoji: "x", shortDescription: "Mark duplicate records", description: "", difficulty: "intermediate" },
    { registryKey: "festival", hubCategory: "events", route: "/contribute/festival", emoji: "x", shortDescription: "Jatras", description: "", difficulty: "intermediate" },
    { registryKey: "kumari_tenure", hubCategory: "kumari", route: "/contribute/kumari-tenure", emoji: "x", shortDescription: "Period of service", description: "", difficulty: "advanced" },
    { registryKey: "source", hubCategory: "provenance", route: "/contribute/source", emoji: "x", shortDescription: "Books", description: "", difficulty: "beginner" },
  ],
  fetchMyWork: vi.fn(),
  listDrafts: vi.fn(),
  clearDraft: vi.fn(),
  push: vi.fn(),
  session: { accessToken: "token", user: { email: "me@example.com" } },
}));

vi.mock("@/lib/ontology/OntologyProvider", () => {
  const registry = {
    classes: {},
    contribute_hub: { hubCategories: [], intents: mocks.intents, quickStart: ["entity", "festival", "entity_proposal"] },
  };
  return { useOntology: () => ({ registry, reload: vi.fn(), degradedReason: null }) };
});
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: mocks.session, status: "authenticated" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/my-work-api", () => ({ fetchMyWork: mocks.fetchMyWork }));
vi.mock("@/lib/ontology/form-drafts", () => ({
  listOntologyFormDrafts: mocks.listDrafts,
  clearOntologyFormDraft: mocks.clearDraft,
}));

import ContributeDashboard from "../page-client";

function item(id: string, stage: MyWorkItem["stage"], over: Partial<MyWorkItem> = {}): MyWorkItem {
  return {
    kind: "entity",
    id,
    ref: id,
    title: `Record ${id}`,
    sentence: null,
    category: null,
    stage,
    raw_status: null,
    submitted_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
    latest_feedback: null,
    links: { detail: `/detail/${id}`, live: null, revise: null },
    ...over,
  };
}

const page = (results: MyWorkItem[], over: Partial<MyWorkPage> = {}): MyWorkPage => {
  const stage_counts: MyWorkPage["stage_counts"] = {};
  for (const i of results) stage_counts[i.stage] = (stage_counts[i.stage] ?? 0) + 1;
  return { count: results.length, stage_counts, results, typical_wait: null, ...over };
};

const hub = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ContributeDashboard />
    </NextIntlClientProvider>,
  );

const region = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  mocks.fetchMyWork.mockReset().mockResolvedValue(page([]));
  mocks.listDrafts.mockReset().mockResolvedValue([]);
  mocks.clearDraft.mockReset().mockResolvedValue(undefined);
  mocks.push.mockReset();
});
afterEach(cleanup);

describe("Your work", () => {
  const sentBack = item("a", "needs_you", {
    latest_feedback: { kind: "changes_requested", text: "Add a page number.", at: "2026-12-03T00:00:00Z" },
    links: { detail: "/detail/a", live: null, revise: "/contribute/entity/revise?entity=a" },
  });

  it("leads with sent-back work, its note and a direct fix, then review and published", async () => {
    mocks.fetchMyWork.mockResolvedValue(
      page(
        [sentBack, item("b", "in_review"), item("c", "published", { links: { detail: "/detail/c", live: "/live/c", revise: null } })],
        { typical_wait: { days: 4, sample: 30 } },
      ),
    );
    hub();
    const back = await screen.findByRole("region", { name: "Sent back to you" });
    expect(within(back).getByText("Add a page number.")).toBeTruthy();
    expect(within(back).getByRole("link", { name: "Revise and resubmit: Record a" }).getAttribute("href")).toBe(
      "/contribute/entity/revise?entity=a",
    );
    expect(within(region("In review")).getByText(/Usually decided within 4 days/)).toBeTruthy();
    expect(within(region("Recently published")).getByRole("link", { name: "Record c" }).getAttribute("href")).toBe("/live/c");
  });

  it("sends a dataset that failed its checks to its own page", async () => {
    mocks.fetchMyWork.mockResolvedValue(page([item("d", "needs_you", { kind: "dataset" })]));
    hub();
    const link = await screen.findByRole("link", { name: "See what to fix: Record d" });
    expect(link.getAttribute("href")).toBe("/detail/d");
  });

  it("finds sent-back work that is older than the first page", async () => {
    const recent = ["1", "2", "3", "4"].map((n) => item(n, "in_review"));
    mocks.fetchMyWork.mockImplementation(async (_token: string, opts: { stages?: string[] }) =>
      opts.stages?.includes("needs_you")
        ? page([sentBack])
        : page(recent, { count: 81, stage_counts: { in_review: 80, needs_you: 1 } }),
    );
    hub();
    expect(await screen.findByRole("link", { name: "Revise and resubmit: Record a" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "See all 80" }).getAttribute("href")).toBe(
      "/contribute/my-contributions?show=in_review",
    );
    // Only the group that was missing items costs a second request.
    expect(mocks.fetchMyWork).toHaveBeenCalledTimes(2);
  });

  it("says so when nothing is waiting, and points to declined work", async () => {
    mocks.fetchMyWork.mockResolvedValue(page([item("n", "not_accepted")]));
    hub();
    expect(await screen.findByText("Nothing is waiting for you right now.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /reviewers/ }).getAttribute("href")).toBe(
      "/contribute/my-contributions?show=closed",
    );
  });

  it("offers drafts from this browser and the server, and confirms before discarding", async () => {
    mocks.listDrafts.mockResolvedValue([
      { storageKey: "k1", classKey: "festival", title: "Indra Jatra", savedAt: "2026-12-05T00:00:00Z" },
      { storageKey: "k2", classKey: "no_such_type", title: "Gone", savedAt: "2026-12-05T00:00:00Z" },
    ]);
    mocks.fetchMyWork.mockResolvedValue(
      page([
        item("r", "draft", {
          kind: "relationship",
          links: { detail: "/detail/r", live: null, revise: "/contribute/relationship-proposal?id=r" },
        }),
      ]),
    );
    hub();
    const drafts = await screen.findByRole("region", { name: "Drafts to resume" });
    expect(mocks.listDrafts).toHaveBeenCalledWith("me@example.com");
    expect(within(drafts).getByText(/Festival, saved in this browser/)).toBeTruthy();
    expect(within(drafts).queryByText("Gone")).toBeNull();
    expect(within(drafts).getByRole("link", { name: "Resume: Indra Jatra" }).getAttribute("href")).toBe("/contribute/festival");
    expect(within(drafts).getByRole("link", { name: "Resume: Record r" }).getAttribute("href")).toBe(
      "/contribute/relationship-proposal?id=r",
    );

    await userEvent.click(within(drafts).getByRole("button", { name: "Discard draft: Indra Jatra" }));
    expect(mocks.clearDraft).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(screen.queryByText("Indra Jatra")).toBeNull());
    expect(mocks.clearDraft).toHaveBeenCalledWith("k1");
  });

  it("gives a newcomer the process up front and no empty panels", async () => {
    hub();
    await waitFor(() => expect(screen.queryByRole("region", { name: "Your work" })).toBeNull());
    const process = screen.getByRole("heading", { name: "What happens after you submit" });
    const finder = screen.getByRole("heading", { name: "What are you adding?" });
    expect(process.compareDocumentPosition(finder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the rest of the page when the work cannot be loaded, and retries", async () => {
    mocks.fetchMyWork.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(page([sentBack]));
    hub();
    const alert = await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: /^Person/ })).toBeTruthy();
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Sent back to you" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Ways in and type finder", () => {
  const finder = () => region("What are you adding?");

  it("offers the three ways in without the catch-all or the duplicate task as starts", async () => {
    hub();
    const hrefs = within(region("Ways to contribute")).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/contribute/festival", "#add-new", "/contribute/improve", "/contribute/dataset"]);
    await screen.findByRole("region", { name: "Ways to contribute" });
  });

  it("shows exactly as many types as 'See all' promises", async () => {
    hub();
    // The ways in change place once the history is known.
    await waitFor(() => expect(screen.queryByRole("region", { name: "Your work" })).toBeNull());
    expect(within(finder()).queryByRole("link", { name: /tenure/ })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "See all 7 types" }));
    expect(within(finder()).getAllByRole("link")).toHaveLength(7);
    expect(within(finder()).queryByRole("link", { name: /duplicate/ })).toBeNull();
  });

  it("toggles specialist types within their own group, catch-all last among the rest", async () => {
    hub();
    const toggle = screen.getByRole("button", { name: "Show 1 specialist type" });
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(region("Events & rituals")).getByRole("link", { name: /tenure/ })).toBeTruthy();
    const places = within(region("Places & things")).getAllByRole("link");
    expect(places[places.length - 1].textContent).toMatch(/Something else/);
  });

  it.each([
    ["mandir", "/contribute/structure"],
    ["god", "/contribute/deity"],
    ["photo", "/contribute/source"],
    ["kumari", "/contribute/kumari-tenure"],
  ])("puts the right type first for %s, and Enter opens it", async (word, route) => {
    hub();
    await userEvent.keyboard("/");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    await userEvent.keyboard(word);
    expect(within(finder()).getAllByRole("link")[0].getAttribute("href")).toBe(route);
    await userEvent.keyboard("{Enter}");
    expect(mocks.push).toHaveBeenCalledWith(route);
  });

  it("moves into results with the arrows, clears with Escape and offers a way out", async () => {
    hub();
    const box = screen.getByRole("searchbox");
    await userEvent.type(box, "person{ArrowDown}");
    expect(document.activeElement?.getAttribute("href")).toBe("/contribute/person");
    await userEvent.keyboard("{ArrowUp}{Escape}");
    expect((box as HTMLInputElement).value).toBe("");
    await userEvent.type(box, "zzzz{Enter}");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Search existing records" }).getAttribute("href")).toBe("/contribute/improve");
  });
});
