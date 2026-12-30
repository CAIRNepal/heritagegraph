// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RecordHero } from "@/components/imdb/RecordHero";
import { buildPageLayout } from "@/lib/page-layout";
import { makeRecord } from "@/test/fixtures";

afterEach(cleanup);

describe("the record's fact tiles", () => {
  it("let a last odd tile span both columns", () => {
    const record = makeRecord();
    render(<RecordHero record={record} layout={buildPageLayout(record)} />);
    const grid = screen.getByText("Source").closest("dl")!;
    expect(grid.className).toContain("[&>div:last-child:nth-child(odd)]:col-span-2");
  });
});
