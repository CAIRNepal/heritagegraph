// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";

const session = vi.hoisted(() => ({ data: { accessToken: "tok" }, status: "authenticated" }));
vi.mock("next-auth/react", () => ({ useSession: () => session }));

import { AgreementPanel } from "../agreement-panel";
import { formatYears } from "../calendar-panel";
import { DecisionGuide } from "../decision-guide";
import { SensitivityBanner } from "../sensitivity-banner";
import { SourcePanel } from "../source-panel";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const show = (node: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {node}
    </NextIntlClientProvider>,
  );

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const t = en.reviewAids;

describe("review aids", () => {
  it("renders nothing when there is nothing to say", async () => {
    fetchMock.mockResolvedValue(json({ show: false }));
    const { container } = show(<AgreementPanel entityId="e" />);
    expect(screen.getByRole("status")).toBeTruthy();
    await waitFor(() => expect(container.textContent).toBe(""));
    expect(String(fetchMock.mock.calls[0][0])).toContain("/review-aids/e/agreement/");
  });

  it("keeps a failure inside its panel and retries", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500));
    fetchMock.mockResolvedValueOnce(json({ show: true, sample: 12, agreed: 9, percent: 75 }));
    show(<AgreementPanel entityId="e" />);
    fireEvent.click(await screen.findByRole("button", { name: t.state.retry }));
    expect(await screen.findByText("75%")).toBeTruthy();
    expect(screen.getByText(t.agreement.caveat)).toBeTruthy();
  });

  it("says so when the role may not read", async () => {
    fetchMock.mockResolvedValue(json({}, 403));
    show(<SensitivityBanner entityId="e" />);
    expect(await screen.findByText(t.state.forbidden)).toBeTruthy();
  });

  it("links out to a source and never embeds it", async () => {
    fetchMock.mockResolvedValue(
      json({
        show: true,
        claim: { name: "Taleju", record_type: "Deity", confidence: "", values: [], description: "" },
        citation: "",
        citation_kind: "",
        citation_url: "",
        restricted: 0,
        sources: [
          {
            id: "s",
            name: "Chronicle",
            kind: "web",
            kind_label: "Web Resource",
            citation: "",
            author: "",
            year: "",
            language: "",
            access_tier: "public",
            url: "https://example.org/page",
            iiif_manifest_url: "",
            file_name: "scan.pdf",
          },
        ],
      }),
    );
    const { container } = show(<SourcePanel entityId="e" />);
    const link = await screen.findByRole("link", { name: t.sources.open });
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(container.querySelector("iframe, img, embed, object")).toBeNull();
    expect(screen.getByText(t.questions.kinds.web.first)).toBeTruthy();
    expect(screen.getByText(/scan\.pdf/)).toBeTruthy();
  });

  it("explains each verdict a reviewer can give", () => {
    show(<DecisionGuide />);
    expect(screen.getByText(t.guide.request_changes.happens)).toBeTruthy();
    expect(screen.queryByText(t.verdicts.accept_with_edits)).toBeNull();
  });

  it("formats year ranges", () => {
    expect(formatYears([2015, 2016], "BCE")).toBe("2015–2016");
    expect(formatYears([-300, -300], "BCE")).toBe("300 BCE");
  });
});
