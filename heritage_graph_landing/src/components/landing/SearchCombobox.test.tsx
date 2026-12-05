// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/language-store";
import type { RecordCard } from "@/lib/heritage-record";
import { makeCard } from "@/test/fixtures";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { SearchCombobox } from "./SearchCombobox";

const optionsNow = () => Array.from(document.querySelectorAll<HTMLElement>("li[role=option]"));
const findOptions = () => waitFor(() => { const o = optionsNow(); if (o.length === 0) throw new Error("no options"); return o; });

const CARDS: RecordCard[] = [
  makeCard(),
  makeCard({ id: "Q301339", name: "Indra Jatra", name_ne: "इन्द्रजात्रा", category: "festivals", type: "festival", location: "Kathmandu" }),
];
/** Fake suggestion source: case-insensitive name match, like the real search. */
const suggest = vi.fn(async (q: string, category?: string) =>
  CARDS.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) && (!category || c.category === category)),
);

beforeEach(() => {
  suggest.mockClear();
  push.mockClear();
  localStorage.clear();
});
afterEach(cleanup);

describe("SearchCombobox", () => {
  it("exposes combobox/listbox semantics", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    const input = screen.getByRole("combobox", { name: "Search the archive" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    await user.type(input, "pashu");
    const list = await screen.findByRole("listbox", { name: "Suggestions" });
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-controls")).toBe(list.id);
    expect(optionsNow().length).toBeGreaterThan(0);
  });

  it("suggests nothing for a single character", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "p");
    await new Promise((r) => setTimeout(r, 350));
    expect(optionsNow()).toHaveLength(0);
    expect(suggest).not.toHaveBeenCalled();
  });

  it("shows type and location for each suggestion", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "indra");
    const opt = (await findOptions())[0];
    expect(opt.textContent).toContain("Indra Jatra");
    expect(opt.textContent).toContain("Festival");
    expect(opt.textContent).toContain("Kathmandu");
  });

  it("is tolerant of case", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "PASHUPATINATH");
    expect((await findOptions())[0].textContent).toContain("Pashupatinath");
  });

  it("walks options with arrows (aria-activedescendant) and opens the record on Enter", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    const input = screen.getByRole("combobox", { name: "Search the archive" });
    await user.type(input, "pashu");
    await findOptions();
    await user.keyboard("{ArrowDown}");
    const first = optionsNow()[0];
    expect(input.getAttribute("aria-activedescendant")).toBe(first.id);
    expect(first.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/heritage\//));
  });

  it("submits the typed query to explore when no option is active", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "zzz{Enter}");
    expect(push).toHaveBeenCalledWith("/explore?q=zzz");
  });

  it("closes the list on Escape", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "pashu");
    await findOptions();
    await user.keyboard("{Escape}");
    expect(optionsNow()).toHaveLength(0);
  });

  it("scopes the search to the chosen category", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.selectOptions(screen.getByLabelText("Search scope"), "festivals");
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "indra");
    await waitFor(() => expect(suggest).toHaveBeenLastCalledWith("indra", "festivals", expect.anything()));
  });

  it("coalesces fast typing into one request", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "pashupati");
    await findOptions();
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(suggest.mock.calls[0][0]).toBe("pashupati");
  });

  it("stays usable when suggestions fail: no list, and Enter still searches", async () => {
    const user = userEvent.setup();
    const failing = vi.fn(async () => {
      throw new Error("down");
    });
    render(<SearchCombobox suggest={failing} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "pashu");
    await waitFor(() => expect(failing).toHaveBeenCalled());
    expect(optionsNow()).toHaveLength(0);
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/explore?q=pashu");
  });

  it("emphasises the Nepali name when the language is Nepali", async () => {
    setLanguage("ne");
    const user = userEvent.setup();
    render(<SearchCombobox suggest={suggest} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "indra");
    const opt = (await findOptions())[0];
    expect(opt.querySelector("[data-primary]")?.textContent).toBe("इन्द्रजात्रा");
  });
});
