// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslator } from "./testkit";

vi.mock("next-intl", () => ({ useTranslations: (ns: string) => makeTranslator(ns) }));
const roles = vi.hoisted(() => ({ value: { isModerator: false, isLoading: false } }));
vi.mock("@/hooks/use-user-roles", () => ({ useUserRoles: () => roles.value }));

import { ModeratorGate } from "../ModeratorGate";

afterEach(cleanup);

describe("ModeratorGate", () => {
  it("shows not authorised to non-moderators and hides the content", () => {
    roles.value = { isModerator: false, isLoading: false };
    render(
      <ModeratorGate>
        <p>secret queue</p>
      </ModeratorGate>,
    );
    expect(screen.getByText("Not authorised")).toBeTruthy();
    expect(screen.queryByText("secret queue")).toBeNull();
  });

  it("shows a checking state while roles load", () => {
    roles.value = { isModerator: false, isLoading: true };
    render(
      <ModeratorGate>
        <p>secret queue</p>
      </ModeratorGate>,
    );
    expect(screen.getByText("Checking your access…")).toBeTruthy();
    expect(screen.queryByText("secret queue")).toBeNull();
  });

  it("renders content for moderators", () => {
    roles.value = { isModerator: true, isLoading: false };
    render(
      <ModeratorGate>
        <p>secret queue</p>
      </ModeratorGate>,
    );
    expect(screen.getByText("secret queue")).toBeTruthy();
  });
});
