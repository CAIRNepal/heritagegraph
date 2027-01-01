// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import { ContributorHistory } from "@/components/platform-admin/insights/contributor-history";
import { FlagInbox } from "@/components/platform-admin/insights/flag-inbox";
import { SECTIONS } from "@/components/platform-admin/insights/shared";

vi.mock("next/navigation", () => ({
  usePathname: () => "/platform-admin/flags",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { accessToken: "t" } }) }));
vi.mock("@/hooks/use-user-roles", () => ({ useUserRoles: () => ({ isStaff: false }) }));

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })),
  );
}

function show() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <FlagInbox />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("admin insights", () => {
  it("has a nav label, title and lead for every section", () => {
    const messages = en.adminInsights as unknown as Record<string, Record<string, string>>;
    for (const { key } of SECTIONS) {
      for (const field of ["nav", "title", "lead"]) expect(messages[key]?.[field]).toBeTruthy();
    }
  });

  it("lists a flag and hides staff-only sections from curators", async () => {
    respond(200, {
      count: 1,
      by_type: { sensitive_content: 1 },
      results: [
        {
          id: "f1",
          flag_type: "sensitive_content",
          reason: "Private rite",
          entity: { id: "e1", name: "Patan gate" },
          flagged_by: { username: "a", name: "Asha" },
          created_at: "2026-12-01T00:00:00Z",
          resolved_by: null,
          resolved_at: null,
        },
      ],
    });
    show();
    expect(await screen.findByText("Private rite")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resolve" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "AI controls" })).toBeNull();
  });

  it("summarises a contributor", async () => {
    respond(200, {
      terms: { current_version: "2", accepted_version: "1", accepted_at: "2026-01-02T00:00:00Z" },
      contributions: { accepted: 3 },
      decisions_received: {},
      flags: { on_their_work: 2, open_on_their_work: 1, raised_by_them: 0 },
      datasets: null,
    });
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ContributorHistory userId="u1" />
      </NextIntlClientProvider>,
    );
    expect(await screen.findByText("1 open on their work")).toBeTruthy();
    expect(screen.getByText("Current version 2")).toBeTruthy();
    expect(screen.queryByText("Datasets")).toBeNull();
  });

  it("shows the forbidden state on 403", async () => {
    respond(403, { detail: "No." });
    show();
    expect(await screen.findByText("Not available to your account")).toBeTruthy();
  });
});
