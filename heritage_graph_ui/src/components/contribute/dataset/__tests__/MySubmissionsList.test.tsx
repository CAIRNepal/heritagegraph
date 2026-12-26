// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));

vi.mock("next-intl", async () => (await import("@/components/moderation/__tests__/testkit")).nextIntlMock());

import { MySubmissionsList } from "../MySubmissionsList";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (id: string, title: string, status: string, created_at: string) => ({
  id,
  title,
  status,
  created_at,
});

describe("MySubmissionsList", () => {
  it("lists submissions in the server order with status in words and a link to the detail page", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          row("b", "<b>Newest</b>", "PENDING_REVIEW", "2026-03-01T10:00:00Z"),
          row("c", "Published one", "IMPORTED", "2026-02-01T10:00:00Z"),
          row("a", "Older upload", "VALIDATION_FAILED", "2026-01-01T10:00:00Z"),
        ]),
        { status: 200 },
      ),
    );
    render(<MySubmissionsList />);
    const links = (await screen.findAllByRole("link", {
      name: /Older upload|Newest|Published one/,
    })) as HTMLAnchorElement[];
    expect(links.map((l) => l.textContent)).toEqual(["<b>Newest</b>", "Published one", "Older upload"]);
    expect(links[0].getAttribute("href")).toBe("/contribute/dataset/b");
    expect(screen.getByText("Waiting for review")).toBeTruthy();
    expect(screen.getByText("Failed validation")).toBeTruthy();
    expect(screen.getByText("Published")).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/v1\/data\/dataset-submissions\/\?limit=20&offset=0$/);
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("accepts a paginated response", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ results: [row("a", "Only", "REJECTED", "2026-01-01T10:00:00Z")] }), {
        status: 200,
      }),
    );
    render(<MySubmissionsList />);
    expect(await screen.findByText("Rejected")).toBeTruthy();
  });

  it("shows a loading state first", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<MySubmissionsList />);
    expect(screen.getByText(/loading/i)).toBeTruthy();
  });

  it("shows an empty state pointing to the upload page", async () => {
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    render(<MySubmissionsList />);
    expect(await screen.findByText(/no dataset submissions yet/i)).toBeTruthy();
    const link = screen.getAllByRole("link", { name: /upload a dataset/i })[1] as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/contribute/dataset");
  });

  it("shows an error state on a failed request", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    render(<MySubmissionsList />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not load/i);
  });

  it("shows an error state on a network failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    render(<MySubmissionsList />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not load/i);
  });
});
