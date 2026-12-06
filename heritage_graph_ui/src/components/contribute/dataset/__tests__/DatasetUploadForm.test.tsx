// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));

import messages from "../../../../../messages/en.json";
import { DatasetUploadForm } from "../DatasetUploadForm";

const fetchMock = vi.fn();

/** The terms dialog is always mounted, so the form needs the intl provider. */
function renderForm() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DatasetUploadForm />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  // jsdom lacks ResizeObserver (used by the Radix checkbox).
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BY = "https://creativecommons.org/licenses/by/4.0/";

async function fillAndSubmit(file: File = new File(["@prefix : <x> ."], "data.ttl")) {
  const user = userEvent.setup({ applyAccept: false });
  await user.type(screen.getByLabelText(/^Title/), "Bhaktapur monuments");
  await user.type(screen.getByLabelText(/^Institution/), "CAIR-Nepal");
  await user.selectOptions(screen.getByLabelText(/^Licence/), BY);
  await user.upload(screen.getByLabelText(/Turtle file/), file);
  await user.click(screen.getByRole("button", { name: /upload dataset/i }));
}

const SUBMISSION = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Bhaktapur monuments",
  status: "PENDING_REVIEW",
  validation_report: {
    conforms: true,
    parse: { ok: true, error: null, line: null },
    counts: { triples: 10, subjects: 2 },
    shacl: { violations: [] },
    namespace_errors: [],
    existing_subjects: [],
    catalog_preview: [],
    generated_at: null,
  },
};

describe("DatasetUploadForm", () => {
  it("restricts the picker to .ttl and rejects other files without calling the API", async () => {
    renderForm();
    const input = screen.getByLabelText(/Turtle file/) as HTMLInputElement;
    expect(input.accept).toBe(".ttl");
    await fillAndSubmit(new File(["{}"], "data.jsonld"));
    expect(screen.getByText(/only .ttl/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers the three licences with IRIs, the sample link and required fields", () => {
    renderForm();
    const options = Array.from(screen.getByLabelText(/^Licence/).querySelectorAll("option"));
    expect(options.map((o) => o.value).filter(Boolean)).toEqual([
      "https://creativecommons.org/publicdomain/zero/1.0/",
      BY,
      "https://creativecommons.org/licenses/by-sa/4.0/",
    ]);
    const link = screen.getByRole("link", { name: /sample/i }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/samples/sample_bhaktapur.ttl");
    expect(screen.getAllByText(/https:\/\/cair-nepal.org\/heritagegraph\/resource\//).length).toBeGreaterThan(0);
    expect(screen.getByText(/cannot be published/i)).toBeTruthy();
  });

  it("posts multipart with the bearer token, shows loading, then the report", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    renderForm();
    await fillAndSubmit();

    const button = (await screen.findByRole("button", { name: /uploading/i })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/v1\/data\/dataset-submissions\/$/);
    expect(init.headers.Authorization).toBe("Bearer tok-123");
    const body = init.body as FormData;
    expect((body.get("file") as File).name).toBe("data.ttl");
    expect(body.get("title")).toBe("Bhaktapur monuments");
    expect(body.get("institution")).toBe("CAIR-Nepal");
    expect(body.get("licence")).toBe(BY);
    expect(body.get("contains_sensitive")).toBe("false");

    resolve(new Response(JSON.stringify(SUBMISSION), { status: 201 }));
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
  });

  it("shows the report for a submission that failed validation (still HTTP 201)", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          ...SUBMISSION,
          status: "VALIDATION_FAILED",
          validation_report: { ...SUBMISSION.validation_report, conforms: false, parse: { ok: false, error: "oops", line: 3 } },
        }),
        { status: 201 },
      ),
    );
    renderForm();
    await fillAndSubmit();
    expect(await screen.findByText("Failed validation")).toBeTruthy();
    expect(screen.getByText(/line 3/i)).toBeTruthy();
  });

  it("shows the API error message and re-enables the form", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "The file is larger than the 20 MB limit.", details: {} }), { status: 413 }),
    );
    renderForm();
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/20 MB limit/));
    expect((screen.getByRole("button", { name: /upload dataset/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("sends no resubmission_of by default", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(SUBMISSION), { status: 201 }));
    renderForm();
    await fillAndSubmit();
    await screen.findByText("Waiting for review");
    expect((fetchMock.mock.calls[0][1].body as FormData).has("resubmission_of")).toBe(false);
  });

  it("shows a network error", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    renderForm();
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not reach/i));
  });

  it("asks for the contributor terms when the server requires them, then retries the upload", async () => {
    const consent = {
      terms_version: "2026-11-18",
      terms: ["Published under CC BY 4.0."],
      accepted: false,
      accepted_version: null,
      accepted_at: null,
      show_on_leaderboard: true,
    };
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: "Please accept the contributor terms before contributing.", code: "contributor_terms_required" }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(consent), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...consent, accepted: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(SUBMISSION), { status: 201 }));
    renderForm();
    await fillAndSubmit();

    await userEvent.click(await screen.findByRole("button", { name: /agree/i }));
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
