// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import en from "../../../../../messages/en.json";
import { ProgressTimeline } from "@/components/contribute/work/progress-timeline";
import { StageBadge } from "@/components/contribute/work/stage-badge";

function withIntl(node: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={en}>
      {node}
    </NextIntlClientProvider>
  );
}

describe("StageBadge", () => {
  it("names the stage in words", () => {
    render(withIntl(<StageBadge stage="needs_you" />));
    expect(screen.getByText("Needs you")).toBeTruthy();
  });

  it("shows an unrecognised stage as unknown, not pending", () => {
    render(withIntl(<StageBadge stage={"from_the_future" as never} />));
    expect(screen.getByText("Status unknown")).toBeTruthy();
    expect(screen.queryByText("In review")).toBeNull();
  });
});

describe("ProgressTimeline", () => {
  it("lists the three steps with a word for each state", () => {
    render(withIntl(<ProgressTimeline stage="in_review" />));
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(screen.getByText("Received")).toBeTruthy();
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByText("Not yet")).toBeTruthy();
  });

  it("says when it is the contributor's turn", () => {
    render(withIntl(<ProgressTimeline stage="needs_you" />));
    expect(screen.getByText("Your turn")).toBeTruthy();
  });

  it("renders nothing when the stage tells us nothing reliable", () => {
    const { container } = render(withIntl(<ProgressTimeline stage="unknown" />));
    expect(container.querySelector("ol")).toBeNull();
  });
});
