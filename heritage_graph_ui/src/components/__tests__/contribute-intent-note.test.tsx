// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import en from "../../../messages/en.json";
import ne from "../../../messages/ne.json";
import { ContributeIntentNote } from "@/components/contribute/contribute-intent-note";
import { CONTRIBUTE_INTENTS } from "@/lib/contribute-intent";

describe("ContributeIntentNote", () => {
  it.each([
    ["en", en],
    ["ne", ne],
  ] as const)("has a title and body for every intent in %s", (locale, messages) => {
    for (const intent of CONTRIBUTE_INTENTS) {
      const { unmount, container } = render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ContributeIntentNote intent={intent} targetFieldKey={null} onJump={() => {}} />
        </NextIntlClientProvider>,
      );
      expect(container.textContent).not.toContain("contributeIntent.");
      unmount();
    }
  });

  it("jumps to the target field", () => {
    const onJump = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ContributeIntentNote intent="date" targetFieldKey="was_produced_by_event" onJump={onJump} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Add a date")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to the field" }));
    expect(onJump).toHaveBeenCalledWith("was_produced_by_event");
  });
});
