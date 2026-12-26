// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { accessToken: "tok-123" }, status: "authenticated" }),
}));

// jsdom has no Web Worker; each test says what the check found.
const startLocalCheck = vi.fn();
vi.mock("@/lib/dataset-submission/local-check", () => ({
  startLocalCheck: (...args: unknown[]) => startLocalCheck(...args),
}));

import messages from "../../../../../messages/en.json";
import { DatasetUploadForm } from "../DatasetUploadForm";

const fetchMock = vi.fn();

/** Stands in for XMLHttpRequest: tests answer each upload by hand. */
class FakeXHR {
  static all: FakeXHR[] = [];
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: FormData | null = null;
  status = 0;
  responseText = "";
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXHR.all.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(body: FormData) {
    this.body = body;
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.();
  }
  fail() {
    this.onerror?.();
  }
}

/** The nth upload request, once the form has sent it. */
async function upload(n = 0): Promise<FakeXHR> {
  await waitFor(() => expect(FakeXHR.all.length).toBeGreaterThan(n));
  return FakeXHR.all[n];
}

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
  startLocalCheck.mockReset();
  startLocalCheck.mockImplementation(() => ({ result: Promise.resolve({ kind: "unavailable" }), cancel: vi.fn() }));
  FakeXHR.all = [];
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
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
    expect(FakeXHR.all).toHaveLength(0);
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
    renderForm();
    await fillAndSubmit();

    const button = (await screen.findByRole("button", { name: /uploading/i })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    const xhr = await upload();
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toMatch(/\/api\/v1\/data\/dataset-submissions\/$/);
    expect(xhr.headers.Authorization).toBe("Bearer tok-123");
    expect(xhr.headers["Content-Type"]).toBeUndefined();
    const body = xhr.body as FormData;
    expect((body.get("file") as File).name).toBe("data.ttl");
    expect(body.get("title")).toBe("Bhaktapur monuments");
    expect(body.get("institution")).toBe("CAIR-Nepal");
    expect(body.get("licence")).toBe(BY);
    expect(body.get("contains_sensitive")).toBe("false");

    xhr.respond(201, SUBMISSION);
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
  });

  it("shows upload progress, then a validating state once every byte is sent", async () => {
    renderForm();
    await fillAndSubmit();
    const xhr = await upload();

    act(() => xhr.progress(5 * 1024 * 1024, 20 * 1024 * 1024));
    expect(screen.getByRole("progressbar", { name: "Uploading" })).toBeTruthy();
    expect(screen.getByText(/Uploading 5\.0 MB of 20\.0 MB \(25%\)/)).toBeTruthy();

    act(() => xhr.progress(20 * 1024 * 1024, 20 * 1024 * 1024));
    expect(screen.getByRole("progressbar", { name: "Validating" })).toBeTruthy();
    expect(screen.getByText(/Upload complete\. Validating on the server/)).toBeTruthy();

    xhr.respond(201, SUBMISSION);
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("explains a validation timeout instead of showing the raw code", async () => {
    renderForm();
    await fillAndSubmit();
    (await upload()).respond(400, { error: "validation_timeout", details: { limit_seconds: 30 } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/30-second limit/));
    expect(screen.getByRole("alert").textContent).toMatch(/smaller \.ttl files/);
    expect(screen.getByRole("alert").textContent).not.toMatch(/validation_timeout/);
  });

  it("shows the report for a submission that failed validation (still HTTP 201)", async () => {
    renderForm();
    await fillAndSubmit();
    (await upload()).respond(201, {
      ...SUBMISSION,
      status: "VALIDATION_FAILED",
      validation_report: { ...SUBMISSION.validation_report, conforms: false, parse: { ok: false, error: "oops", line: 3 } },
    });
    expect(await screen.findByText("Failed validation")).toBeTruthy();
    expect(screen.getByText(/line 3/i)).toBeTruthy();
  });

  it("shows the API error message and re-enables the form", async () => {
    renderForm();
    await fillAndSubmit();
    (await upload()).respond(413, { error: "The file is larger than the 20 MB limit.", details: {} });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/20 MB limit/));
    expect((screen.getByRole("button", { name: /upload dataset/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("sends no resubmission_of by default", async () => {
    renderForm();
    await fillAndSubmit();
    const xhr = await upload();
    xhr.respond(201, SUBMISSION);
    await screen.findByText("Waiting for review");
    expect((xhr.body as FormData).has("resubmission_of")).toBe(false);
  });

  it("shows a network error", async () => {
    renderForm();
    await fillAndSubmit();
    (await upload()).fail();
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
    // Consent lookup, then acceptance; the uploads themselves go through XHR.
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify(consent), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...consent, accepted: true }), { status: 200 }));
    renderForm();
    await fillAndSubmit();
    (await upload(0)).respond(403, {
      detail: "Please accept the contributor terms before contributing.",
      code: "contributor_terms_required",
    });

    await userEvent.click(await screen.findByRole("button", { name: /agree/i }));
    (await upload(1)).respond(201, SUBMISSION);
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeXHR.all).toHaveLength(2);
  });

  it("keeps checking a large file the server validates in the background, then shows the report", async () => {
    renderForm();
    await fillAndSubmit();
    const xhr = await upload();
    act(() => xhr.progress(100, 100));

    vi.useFakeTimers();
    try {
      // Stored but not yet checked: the server answers SUBMITTED at once.
      await act(async () => xhr.respond(201, { ...SUBMISSION, status: "SUBMITTED", validation_report: {} }));
      expect(screen.getByText(/Your file is saved and being checked/)).toBeTruthy();
      expect(screen.getByRole("link", { name: "this submission" }).getAttribute("href")).toBe(
        `/contribute/dataset/${SUBMISSION.id}`,
      );
      expect((screen.getByRole("button", { name: /uploading/i }) as HTMLButtonElement).disabled).toBe(true);

      // First poll: still being checked. Second: done.
      fetchMock
        .mockResolvedValueOnce(new Response(JSON.stringify({ ...SUBMISSION, status: "SUBMITTED" }), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify(SUBMISSION), { status: 200 }));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(/being checked/)).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(3000));
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByText("Waiting for review")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(new RegExp(`dataset-submissions/${SUBMISSION.id}/$`));
  });
});

describe("DatasetUploadForm local check", () => {
  const found = (result: unknown) => ({ result: Promise.resolve(result), cancel: vi.fn() });

  it("shows the problems and does not send a file that fails", async () => {
    const report = {
      ...SUBMISSION.validation_report,
      conforms: false,
      shacl: {
        violations: [
          { focus_node: "urn:x", path: "http://www.w3.org/2000/01/rdf-schema#label", message: "Missing required property label", severity: "Violation", value: null },
        ],
      },
    };
    startLocalCheck.mockReturnValue(found({ kind: "failed", report }));
    renderForm();
    await fillAndSubmit();

    expect(screen.getByText(/has not been sent/i)).toBeTruthy();
    expect(screen.getByText(/Missing required property label/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /upload dataset/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(FakeXHR.all).toHaveLength(0);
  });

  it("says so and still uploads when the check cannot run", async () => {
    renderForm();
    await fillAndSubmit();

    expect(screen.getByText(/could not be checked on your computer/i)).toBeTruthy();
    await upload();
  });

  it("blocks while checking and cancels the check when the file changes", async () => {
    const cancel = vi.fn();
    startLocalCheck.mockReturnValueOnce({ result: new Promise(() => {}), cancel });
    startLocalCheck.mockReturnValueOnce(found({ kind: "failed", problem: { code: "tooLarge", limit: 1048576 } }));
    renderForm();
    const user = userEvent.setup();
    const button = () => screen.getByRole("button", { name: /upload dataset/i }) as HTMLButtonElement;

    await user.upload(screen.getByLabelText(/Turtle file/), new File(["a"], "a.ttl"));
    expect(button().disabled).toBe(true);
    expect(cancel).not.toHaveBeenCalled();

    await user.upload(screen.getByLabelText(/Turtle file/), new File(["b"], "b.ttl"));
    expect(cancel).toHaveBeenCalled();
    expect(await screen.findByText(/larger than the 1.0 MB limit/)).toBeTruthy();
  });
});
