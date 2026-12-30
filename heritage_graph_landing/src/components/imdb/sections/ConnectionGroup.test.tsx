// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecordRelation } from "@/lib/heritage-record";

import { Connections, connectionSections } from "./Connections";

const item = (n: number, type = ""): RecordRelation => ({
  predicate: "has_current_location",
  label: "Place of",
  direction: "in",
  target: { name: `Test ${n}`, slug: `hg-structure-${n}`, classLabel: type || "Architectural structure" },
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => item(from + i));
const group = (total: number, type = "") => ({
  predicate: "has_current_location",
  direction: "in" as const,
  label: "Place of",
  total,
  type,
});
const names = () => screen.getAllByRole("link").map((a) => a.textContent?.match(/Test \d+/)?.[0]);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("show more connections", () => {
  it("starts with twelve and reveals the ones the page already holds without asking", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<Connections relations={range(0, 20)} groups={[group(20)]} recordId="hg-location-1" />);
    expect(names()).toHaveLength(12);
    await userEvent.click(screen.getByRole("button"));
    expect(names()).toHaveLength(20);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("merges a fetched page without dropping or repeating, then moves focus and announces", async () => {
    // The page arrives with a sample that the first backend page only partly repeats.
    const held = [item(100), ...range(0, 11)];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ results: range(0, 30), totalPages: 1 }) })),
    );
    render(<Connections relations={held} groups={[group(31)]} recordId="hg-location-1" />);
    const before = names();
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(names()).toHaveLength(24));
    expect(names().slice(0, 12)).toEqual(before);
    expect(new Set(names()).size).toBe(24);
    expect(document.activeElement).toBe(screen.getAllByRole("link")[12]);
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain("24 of 31");
  });

  it("counts a place's records by type, under their own headings", () => {
    render(
      <Connections
        relations={[item(1, "Temple"), item(2, "Stupa")]}
        groups={[group(40, "Temple"), group(2, "Stupa")]}
        recordId="hg-location-1"
      />,
    );
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings[0]).toContain("Here · Temple");
    expect(headings[0]).toContain("1 of 40");
    expect(headings[1]).toContain("Stupa");
    expect(headings[1]).toContain("1 of 2");
  });
});

describe("connectionSections", () => {
  const relations = [item(1, "Temple"), item(2), item(3, "Stupa")];

  it("keeps the links and counts that have no type when the same label also has typed ones", () => {
    const sections = connectionSections(relations, [group(1, "Temple"), group(5)]);
    expect(sections.map((s) => [s.key, s.here])).toEqual([
      ["Place of|Temple", { type: "Temple" }],
      ["Place of", { type: "" }],
    ]);
    const rest = sections[1];
    expect(rest.items.map((r) => r.target.name)).toEqual(["Test 2", "Test 3"]);
    expect(rest.groups).toEqual([group(5)]);
  });

  it("adds no plain block when every link is under a type", () => {
    const sections = connectionSections([item(1, "Temple")], [group(1, "Temple")]);
    expect(sections.map((s) => s.key)).toEqual(["Place of|Temple"]);
  });
});

describe("group order by category", () => {
  const to = (predicate: string, label: string, direction: "in" | "out", category?: "deities" | "monuments"): RecordRelation => ({
    predicate,
    label,
    direction,
    target: { name: `Test ${label} ${category}`, classLabel: "Test", category },
  });
  const mixed = [
    to("conceptually_influenced_by", "Influenced by", "out"),
    to("has_religious_tradition", "In this tradition", "in", "monuments"),
    to("has_religious_tradition", "In this tradition", "in", "deities"),
    to("invokes_deity", "Invokes", "out"),
    to("took_place_at", "Takes place at", "out"),
  ];
  const labels = (category: "festivals" | "traditions") =>
    connectionSections(mixed, [], category).map((s) => s.label);

  it("puts where and whom first for a festival", () => {
    expect(labels("festivals").slice(0, 2)).toEqual(["Takes place at", "Invokes"]);
  });

  it("puts a tradition's deities before its monuments", () => {
    const first = connectionSections(mixed, [], "traditions")[0];
    expect(first.label).toBe("In this tradition");
    expect(first.items.map((r) => r.target.category)).toEqual(["deities", "monuments"]);
  });
});
