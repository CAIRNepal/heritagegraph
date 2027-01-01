// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../../messages/en.json";

const mocks = vi.hoisted(() => ({ session: { accessToken: "token" }, query: "", fetchMyWork: vi.fn() }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: mocks.session, status: "authenticated" }) }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/contribute/my-contributions",
}));
vi.mock("@/lib/my-work-api", () => ({ fetchMyWork: mocks.fetchMyWork }));

import MyContributionsClient from "../page-client";

const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <MyContributionsClient />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  mocks.query = "";
  mocks.fetchMyWork.mockReset().mockResolvedValue({
    count: 1,
    stage_counts: { needs_you: 2, draft: 1, in_review: 20, processing: 1, published: 4 },
    typical_wait: null,
    results: [
      {
        kind: "relationship",
        id: "1",
        ref: "1",
        title: "A draft",
        stage: "draft",
        submitted_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
        latest_feedback: null,
        links: { detail: "/d/1", live: null, revise: null },
      },
    ],
  });
});
afterEach(cleanup);

describe("My contributions", () => {
  it("counts the same work in the band and the In review filter, with drafts and sent-back work apart", async () => {
    show();
    expect(await screen.findByRole("button", { name: "In review 21" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Drafts 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Needs you 2" })).toBeTruthy();
    expect(screen.getByText("With reviewers").parentElement?.textContent).toContain("21 items");
  });

  it("opens on the stage the contribute hub links to", async () => {
    mocks.query = "show=draft";
    show();
    expect(await screen.findByRole("heading", { name: "Drafts" })).toBeTruthy();
    expect(mocks.fetchMyWork).toHaveBeenCalledWith("token", expect.objectContaining({ stages: ["draft"] }));
  });
});
