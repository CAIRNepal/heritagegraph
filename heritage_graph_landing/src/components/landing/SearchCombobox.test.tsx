// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dummyRecordSource } from "@/data/dummy-record-source";
import { setLanguage } from "@/lib/language-store";
import type { RecordSource } from "@/lib/record-source";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { SearchCombobox } from "./SearchCombobox";

const optionsNow = () => Array.from(document.querySelectorAll<HTMLElement>("li[role=option]"));
const findOptions = () => waitFor(() => { const o = optionsNow(); if (o.length === 0) throw new Error("no options"); return o; });

beforeEach(() => {
  push.mockClear();
  localStorage.clear();
});
afterEach(cleanup);

describe("SearchCombobox", () => {
  it("exposes combobox/listbox semantics", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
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
    const search = vi.fn<RecordSource["search"]>(dummyRecordSource.search);
    render(<SearchCombobox source={{ ...dummyRecordSource, search }} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "p");
    expect(optionsNow()).toHaveLength(0);
    expect(search).not.toHaveBeenCalled();
  });

  it("shows type and period for each suggestion", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "indra");
    const opt = (await findOptions())[0];
    expect(opt.textContent).toContain("Indra Jatra");
    expect(opt.textContent).toContain("Festivals");
    expect(opt.textContent).toContain("Annual, Bhadra-Ashwin");
  });

  it("is tolerant of case", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "PASHUPATINATH");
    expect((await findOptions())[0].textContent).toContain("Pashupatinath");
  });

  it("walks options with arrows (aria-activedescendant) and opens the record on Enter", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
    const input = screen.getByRole("combobox", { name: "Search the archive" });
    await user.type(input, "maha");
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
    render(<SearchCombobox source={dummyRecordSource} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "zzz{Enter}");
    expect(push).toHaveBeenCalledWith("/explore?q=zzz");
  });

  it("closes the list on Escape", async () => {
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "maha");
    await findOptions();
    await user.keyboard("{Escape}");
    expect(optionsNow()).toHaveLength(0);
  });

  it("scopes the search to the chosen category", async () => {
    const user = userEvent.setup();
    const search = vi.fn<RecordSource["search"]>(dummyRecordSource.search);
    render(<SearchCombobox source={{ ...dummyRecordSource, search }} />);
    await user.selectOptions(screen.getByLabelText("Search scope"), "festivals");
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "maha");
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith("maha", expect.objectContaining({ category: "festivals" })),
    );
  });

  it("emphasises the Nepali name when the language is Nepali", async () => {
    setLanguage("ne");
    const user = userEvent.setup();
    render(<SearchCombobox source={dummyRecordSource} />);
    await user.type(screen.getByRole("combobox", { name: "Search the archive" }), "indra");
    const opt = (await findOptions())[0];
    expect(opt.querySelector("[data-primary]")?.textContent).toBe("इन्द्रजात्रा");
  });
});
