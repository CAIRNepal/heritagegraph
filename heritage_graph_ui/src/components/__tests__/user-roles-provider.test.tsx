// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTranslator } from "../moderation/__tests__/testkit";

const session = vi.hoisted(() => ({
  value: { data: null as unknown, status: "loading" as string },
}));
vi.mock("next-auth/react", () => ({ useSession: () => session.value }));
vi.mock("next-intl", () => ({ useTranslations: (ns: string) => makeTranslator(ns) }));
vi.mock("@/lib/api-base", () => ({ getPublicApiUrl: () => "https://api.test" }));

const apiFetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  apiFetchJson,
  getApiErrorMessage: (_e: unknown, fallback: string) => fallback,
}));

import { ModeratorGate } from "../moderation/ModeratorGate";
import { UserRolesProvider } from "../user-roles-provider";

function renderGate() {
  return render(
    <UserRolesProvider>
      <ModeratorGate>
        <p>secret queue</p>
      </ModeratorGate>
    </UserRolesProvider>,
  );
}

beforeEach(() => apiFetchJson.mockReset());
afterEach(cleanup);

describe("UserRolesProvider with ModeratorGate", () => {
  it("lets a moderator through once their roles load (it used to wait forever)", async () => {
    session.value = { data: { accessToken: "tok" }, status: "authenticated" };
    apiFetchJson.mockResolvedValue({ groups: ["Moderators"], is_staff: false });
    renderGate();
    expect(screen.getByText("Checking your access…")).toBeTruthy();
    expect(await screen.findByText("secret queue")).toBeTruthy();
  });

  it("treats staff as moderators", async () => {
    session.value = { data: { accessToken: "tok" }, status: "authenticated" };
    apiFetchJson.mockResolvedValue({ groups: [], is_staff: true });
    renderGate();
    expect(await screen.findByText("secret queue")).toBeTruthy();
  });

  it("refuses a signed-in user who is not a moderator", async () => {
    session.value = { data: { accessToken: "tok" }, status: "authenticated" };
    apiFetchJson.mockResolvedValue({ groups: ["Contributors"], is_staff: false });
    renderGate();
    expect(await screen.findByText("Not authorised")).toBeTruthy();
    expect(screen.queryByText("secret queue")).toBeNull();
  });

  it("waits while the session is loading instead of flashing not-authorised", async () => {
    session.value = { data: null, status: "loading" };
    renderGate();
    await waitFor(() => expect(screen.getByText("Checking your access…")).toBeTruthy());
    expect(screen.queryByText("Not authorised")).toBeNull();
    expect(apiFetchJson).not.toHaveBeenCalled();
  });
});
