// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { MenuDrawer } from "./MenuDrawer";

afterEach(cleanup);

describe("MenuDrawer", () => {
  it("exposes aria-expanded and aria-controls on the trigger", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    const trigger = screen.getByRole("button", { name: /menu/i });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const dialog = screen.getByRole("dialog");
    expect(trigger.getAttribute("aria-controls")).toBe(dialog.id);
  });

  it("shows the four groups and moves focus inside", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    await user.click(screen.getByRole("button", { name: /menu/i }));
    for (const g of ["Explore", "By category", "Learn", "Take part"]) {
      expect(screen.getByRole("heading", { name: g })).toBeTruthy();
    }
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  it("traps Tab focus inside the drawer in both directions", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    await user.click(screen.getByRole("button", { name: /menu/i }));
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 22; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 22; i++) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    const trigger = screen.getByRole("button", { name: /menu/i });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on backdrop click but not on panel click", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    await user.click(screen.getByRole("button", { name: /menu/i }));
    await user.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.click(screen.getByTestId("drawer-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when a link is chosen", async () => {
    const user = userEvent.setup();
    render(<MenuDrawer />);
    await user.click(screen.getByRole("button", { name: /menu/i }));
    await user.click(screen.getByRole("link", { name: "Monuments" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
