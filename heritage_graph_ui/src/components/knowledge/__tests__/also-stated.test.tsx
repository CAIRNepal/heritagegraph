// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AlsoStated } from "@/components/knowledge/also-stated";
import en from "../../../../messages/en.json";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AlsoStated", () => {
  it("names the dataset and its own licence beside the statements", async () => {
    const statement = {
      source: "Test index",
      institution: "Test Archive",
      licence: "CC BY 4.0",
      licence_url: "https://creativecommons.org/licenses/by/4.0/",
      citation: "",
      facts: [{ label: "Name", value: "Test pillar" }],
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ also_stated: [statement] }))));
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <AlsoStated recordRef="hg-object-1" />
      </NextIntlClientProvider>,
    );
    expect((await screen.findByRole("link", { name: "CC BY 4.0" })).getAttribute("href")).toBe(statement.licence_url);
    expect(screen.getByText("Test pillar")).toBeTruthy();
  });
});
