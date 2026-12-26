// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/assistant-client", async (original) => ({
  ...(await original<typeof import("@/lib/assistant-client")>()),
  getAssistantStatus: vi.fn(async () => ({ enabled: true, message: "" })),
  fetchStories: vi.fn(async () => []),
  askAssistant: vi.fn(async () => ({
    content: "Here are the monuments.",
    sources: [],
    story: null,
    actions: [{ type: "navigate", route_id: "explore", path: "/explore", label: "Explore" }],
  })),
}));

import { ChatWidget } from "./ChatWidget";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  push.mockClear();
});

async function ask(text: string) {
  const user = userEvent.setup();
  render(<ChatWidget />);
  await user.click(screen.getByRole("button", { name: "Open chat" }));
  await user.type(screen.getByRole("textbox"), `${text}{Enter}`);
  await screen.findByText("Here are the monuments.");
}

describe("landing assistant", () => {
  it("moves the visitor without a reload and stays open", async () => {
    await ask("take me to the monuments");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/explore"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Opened Explore")).toBeTruthy();
  });

  it("only suggests the page when the visitor did not ask to go there", async () => {
    await ask("what monuments are there?");
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Open Explore/ })).toBeTruthy();
  });
});
