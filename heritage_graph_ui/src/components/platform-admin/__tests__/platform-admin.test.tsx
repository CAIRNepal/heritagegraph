// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import { accessChange, isLockedOut, type PlatformAdminRole, type PlatformAdminUser } from "@/lib/platform-admin";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn(), push: vi.fn() }));
const session = vi.hoisted(() => ({ data: { accessToken: "tok-123" }, status: "authenticated" }));

vi.mock("next-auth/react", () => ({ useSession: () => session }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/platform-admin/users",
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(nav.query),
}));

import { RoleCard } from "../role-card";
import { UserDirectory } from "../user-directory";

const role = (over: Partial<PlatformAdminRole> = {}): PlatformAdminRole => ({
  id: "role-1",
  role: "domain_expert",
  is_active: true,
  expertise_areas: ["ritual"],
  assigned_by: "Maya Rai",
  updated_at: "2026-12-07T00:00:00Z",
  lock: null,
  ...over,
});
const person = (over: Partial<PlatformAdminUser> = {}): PlatformAdminUser => ({
  id: "user-1",
  username: "asha",
  email: "asha@example.test",
  first_name: "Asha",
  last_name: "Shrestha",
  is_active: true,
  is_staff: false,
  is_superuser: false,
  date_joined: "2026-12-01T00:00:00Z",
  groups: ["Contributors"],
  reviewer_role: null,
  ...over,
});

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), init: init as RequestInit }));
const wrap = (node: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  nav.query = "";
  nav.replace.mockReset();
  nav.push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("role access", () => {
  it("lists what a change gains or loses", () => {
    expect(accessChange(null, "domain_expert")).toEqual({
      gains: ["review", "duplicates", "confidence", "moderation"],
      loses: [],
    });
    expect(accessChange("expert_curator", "community_reviewer")).toEqual({
      gains: [],
      loses: ["confidence", "moderation", "merge", "roles"],
    });
  });

  it("locks only lower roles, and only while the role is active", () => {
    const locked = role({ lock: "self" });
    expect(isLockedOut(locked, "community_reviewer")).toBe(true);
    expect(isLockedOut(locked, null)).toBe(true);
    expect(isLockedOut(locked, "domain_expert")).toBe(false);
    expect(isLockedOut(locked, "expert_curator")).toBe(false);
    expect(isLockedOut(role({ lock: "self", is_active: false }), null)).toBe(false);
  });
});

describe("RoleCard", () => {
  const show = (user: PlatformAdminUser) => {
    const onChanged = vi.fn();
    wrap(<RoleCard user={user} token="tok-123" onChanged={onChanged} />);
    return onChanged;
  };
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

  it("names both roles and the access lost before a demotion", async () => {
    fetchMock.mockResolvedValue(json({}));
    const onChanged = show(person({ reviewer_role: role() }));
    expect(screen.getByText(/Set by Maya Rai on/)).toBeTruthy();
    expect(button("Save changes").disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: /Community reviewer/ }));
    fireEvent.click(button("Save changes"));
    const dialog = within(await screen.findByRole("alertdialog"));
    dialog.getByText("Change Asha Shrestha from Domain expert to Community reviewer?");
    dialog.getByText("They will no longer be able to");
    expect(dialog.queryByText("They will be able to")).toBeNull();

    fireEvent.click(dialog.getByRole("button", { name: "Change role" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls()[0].url).toBe("http://api.test/data/api/reviewer-roles/assign/");
    // Expertise was not touched, so it is not sent and the API keeps it.
    expect(JSON.parse(String(calls()[0].init.body))).toEqual({ user_id: "user-1", role: "community_reviewer" });
  });

  it("saves expertise without a dialog and keeps areas it does not know", async () => {
    fetchMock.mockResolvedValue(json({}));
    const onChanged = show(person({ reviewer_role: role({ expertise_areas: ["buddhist_heritage"] }) }));
    expect(screen.getByRole("checkbox", { name: "buddhist heritage" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "Festival" }));
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(JSON.parse(String(calls()[0].init.body)).expertise_areas).toEqual(["buddhist_heritage", "festival"]);
  });

  it("restores a removed role only when asked", async () => {
    fetchMock.mockResolvedValue(json({}));
    show(person({ groups: ["Reviewers"], reviewer_role: role({ is_active: false }) }));
    screen.getByText("Was: Domain expert");
    screen.getByText(/Still in the Reviewers group/);
    expect(screen.queryByText(/has no reviewer role yet/)).toBeNull();
    for (const option of screen.getAllByRole("radio")) expect(option.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(button("Restore role"));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Restore role" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(String(calls()[0].init.body))).toEqual({ user_id: "user-1", role: "domain_expert" });
  });

  it("removes a role through revoke, and reloads after a refusal", async () => {
    fetchMock.mockResolvedValue(json({ detail: "This is the only active expert curator." }, 409));
    const onChanged = show(person({ reviewer_role: role() }));
    fireEvent.click(button("Remove role"));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove role" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls()[0].url).toBe("http://api.test/data/api/reviewer-roles/role-1/revoke/");
  });

  it("disables what the API would refuse and says why", () => {
    show(person({ reviewer_role: role({ role: "expert_curator", lock: "last_curator" }) }));
    screen.getByText(/only active expert curator/);
    expect(button("Remove role").disabled).toBe(true);
    const radio = (name: RegExp) => screen.getByRole<HTMLButtonElement>("radio", { name });
    expect(radio(/Community reviewer/).disabled).toBe(true);
    expect(radio(/Expert curator/).disabled).toBe(false);
  });
});

describe("UserDirectory", () => {
  const counts = { all: 21, reviewer: 7, curator: 2, staff: 1, inactive: 0, leftover: 1 };
  const serve = (list: unknown, summary: () => Response = () => json(counts)) =>
    fetchMock.mockImplementation(async (url: string) => (String(url).includes("/summary/") ? summary() : json(list)));

  it("counts the filters in one request and points at leftover access", async () => {
    serve({ count: 21, results: [person()] });
    wrap(<UserDirectory />);
    await screen.findByRole("link", { name: "Asha Shrestha" });
    await screen.findByRole("button", { name: /Expert curators\s*2/ });
    expect(calls().filter(({ url }) => url.includes("/summary/"))).toHaveLength(1);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Person", "Access", "Joined"]);

    fireEvent.click(screen.getByRole("button", { name: "Show this person" }));
    expect(nav.replace).toHaveBeenCalledWith("/platform-admin/users?access=leftover", { scroll: false });
  });

  it("still filters when the counts cannot be loaded", async () => {
    serve({ count: 1, results: [person()] }, () => json({}, 500));
    wrap(<UserDirectory />);
    await screen.findByRole("link", { name: "Asha Shrestha" });
    expect(screen.getByRole("button", { name: "Reviewers" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Needs attention" })).toBeNull();
  });

  it("steps back to the last page when the URL points past the end", async () => {
    nav.query = "page=9&sort=oldest";
    serve({ count: 21, results: [] });
    wrap(<UserDirectory />);
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith("/platform-admin/users?page=2&sort=oldest", { scroll: false }),
    );
    expect(screen.queryByText("Nobody found")).toBeNull();
  });
});
