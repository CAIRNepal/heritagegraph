// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { buildPageLayout } from "@/lib/page-layout";
import { makeRecord } from "@/test/fixtures";

import { RecordHero } from "./RecordHero";

afterEach(cleanup);

describe("the hero's other names", () => {
  it("does not repeat the title", () => {
    const record = { ...makeRecord(), name: "परीक्षण", nameNe: "परीक्षण", nameLocal: "परीक्षण" };
    render(<RecordHero record={record} layout={buildPageLayout(record)} />);
    expect(screen.getAllByText("परीक्षण").filter((e) => e.getAttribute("lang") || e.tagName === "P")).toHaveLength(0);
  });
});
