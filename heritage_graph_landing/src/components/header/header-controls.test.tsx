// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearAll, toggleSaved } from "@/lib/local-store";
import { getLanguage } from "@/lib/language-store";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/services" }));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));

import { Header } from "./Header";
import { LanguageToggle } from "./LanguageToggle";
import { SavedLink } from "./SavedLink";

beforeEach(() => {
  localStorage.clear();
  clearAll();
});
afterEach(cleanup);

describe("SavedLink", () => {
  it("shows no badge when empty and a count that follows the local store", () => {
    render(<SavedLink />);
    expect(screen.getByRole("link", { name: "Saved" }).textContent).not.toMatch(/\d/);
    act(() => toggleSaved("Q301339"));
    act(() => toggleSaved("Q1062150"));
    expect(screen.getByRole("link", { name: "2 saved" }).textContent).toContain("2");
    act(() => toggleSaved("Q301339"));
    expect(screen.getByRole("link", { name: "1 saved" })).toBeTruthy();
  });
});

describe("LanguageToggle", () => {
  it("switches and persists the record-name language", async () => {
    const user = userEvent.setup();
    render(<LanguageToggle />);
    const en = screen.getByRole("button", { name: "EN" });
    const ne = screen.getByRole("button", { name: "नेपाली" });
    expect(en.getAttribute("aria-pressed")).toBe("true");
    await user.click(ne);
    expect(ne.getAttribute("aria-pressed")).toBe("true");
    expect(getLanguage()).toBe("ne");
  });

  it("switches the interface to Turkish and relabels itself", async () => {
    const user = userEvent.setup();
    render(
      <>
        <LanguageToggle />
        <SavedLink />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Türkçe" }));
    expect(getLanguage()).toBe("tr");
    expect(screen.getByRole("group", { name: "Dil" })).toBeTruthy();
  });
});

describe("Header", () => {
  it("has a logo home link, curator link and the menu button", () => {
    render(<Header />);
    expect(screen.getByRole("link", { name: /heritagegraph home/i }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: /curator access/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /open menu/i })).toBeTruthy();
  });

  it("focuses search on slash, but not while typing in another input", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Header />
        <input aria-label="other" />
      </>,
    );
    const search = screen.getAllByRole("combobox", { name: "Search the archive" })[0];
    await user.keyboard("/");
    expect(document.activeElement).toBe(search);
    await user.click(screen.getByLabelText("other"));
    await user.keyboard("/");
    expect((screen.getByLabelText("other") as HTMLInputElement).value).toBe("/");
    expect(document.activeElement).toBe(screen.getByLabelText("other"));
  });

  it("opens a mobile search sheet from the search icon", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(screen.getByRole("button", { name: /open search/i }));
    expect(screen.getByRole("dialog", { name: /search/i })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: /search/i })).toBeNull();
  });
});
