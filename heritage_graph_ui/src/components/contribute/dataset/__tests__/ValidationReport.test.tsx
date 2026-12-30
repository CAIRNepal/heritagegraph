// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it , vi } from "vitest";

vi.mock("next-intl", async () => (await import("@/components/moderation/__tests__/testkit")).nextIntlMock());

import { ValidationReport } from "../ValidationReport";
import type { ValidationReportData } from "@/lib/dataset-submission/types";

afterEach(cleanup);

const BASE = "https://cair-nepal.org/heritagegraph/resource/";

function report(overrides: Partial<ValidationReportData> = {}): ValidationReportData {
  return {
    conforms: true,
    parse: { ok: true, error: null, line: null },
    counts: { triples: 42, subjects: 4 },
    shacl: { violations: [] },
    namespace_errors: [],
    existing_subjects: [],
    catalog_preview: [],
    generated_at: null,
    ...overrides,
  };
}

describe("ValidationReport", () => {
  it("states the outcome in words and shows counts", () => {
    render(<ValidationReport report={report()} status="PENDING_REVIEW" />);
    expect(screen.getByText("Waiting for review")).toBeTruthy();
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
  });

  it("says 'Failed validation' for a failed submission", () => {
    render(<ValidationReport report={report({ conforms: false })} status="VALIDATION_FAILED" />);
    expect(screen.getByText("Failed validation")).toBeTruthy();
  });

  it("says how many triples the import will leave out, and nothing when none", () => {
    render(<ValidationReport report={report({ left_out_triples: 3 })} />);
    expect(screen.getByText(/3 triples will be left out/)).toBeTruthy();
    cleanup();
    render(<ValidationReport report={report({ left_out_triples: 0 })} />);
    expect(screen.queryByText(/will be left out/)).toBeNull();
  });

  it("groups violations by record with plain property names", () => {
    const a = `${BASE}structure/a`;
    const b = `${BASE}structure/b`;
    const label = "http://www.w3.org/2000/01/rdf-schema#label";
    render(
      <ValidationReport
        status="VALIDATION_FAILED"
        report={report({
          conforms: false,
          shacl: {
            violations: [
              { focus_node: a, path: label, message: "Missing required property label", severity: "Violation", value: null },
              { focus_node: a, path: "https://cair-nepal.org/heritagegraph/guthiType", message: "Missing required property guthiType", severity: "Violation", value: null },
              { focus_node: b, path: label, message: "Missing required property label", severity: "Violation", value: null },
            ],
          },
        })}
      />,
    );
    const groups = screen.getAllByRole("group");
    expect(groups).toHaveLength(2);
    expect(within(groups[0]).getByText(a)).toBeTruthy();
    expect(within(groups[0]).getAllByRole("listitem")).toHaveLength(2);
    expect(within(groups[0]).getByText(/Guthi type/)).toBeTruthy();
    expect(within(groups[1]).getAllByRole("listitem")).toHaveLength(1);
    expect(within(groups[1]).getByText(/Label/)).toBeTruthy();
  });

  it("shows the parse error with its line number", () => {
    render(
      <ValidationReport
        status="VALIDATION_FAILED"
        report={report({ conforms: false, parse: { ok: false, error: "bad token", line: 17 } })}
      />,
    );
    expect(screen.getByText(/line 17/i)).toBeTruthy();
    expect(screen.getByText(/bad token/)).toBeTruthy();
  });

  it("lists namespace errors and existing-subject warnings", () => {
    render(
      <ValidationReport
        status="PENDING_REVIEW"
        report={report({
          namespace_errors: [{ subject: "http://example.org/x", message: "Outside namespace" }],
          existing_subjects: [`${BASE}monument/1`],
        })}
      />,
    );
    expect(screen.getByText("http://example.org/x")).toBeTruthy();
    expect(screen.getByText(/already exist/i)).toBeTruthy();
    expect(screen.getByText(`${BASE}monument/1`)).toBeTruthy();
  });

  it("renders hostile contributed text as inert text", () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    const { container } = render(
      <ValidationReport
        status="VALIDATION_FAILED"
        report={report({
          conforms: false,
          parse: { ok: false, error: evil, line: 1 },
          namespace_errors: [{ subject: evil, message: evil }],
          shacl: {
            violations: [{ focus_node: evil, path: evil, message: evil, severity: "Violation", value: evil }],
          },
        })}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
  });
});
