import { ClientPagedList } from "@/components/client-paged-list";
import { cn } from "@/lib/utils";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import { existingSubjectIri } from "@/lib/dataset-submission/report";
import type { SubmissionStatus, ValidationReportData } from "@/lib/dataset-submission/types";

import { ValidationIssues } from "./ValidationIssues";

interface SubmissionStatusLabelProps {
  status: SubmissionStatus;
}

/** Status as a text label (never colour alone). */
export function SubmissionStatusLabel({ status }: SubmissionStatusLabelProps) {
  const failed = status === "VALIDATION_FAILED" || status === "REJECTED" || status === "IMPORT_FAILED";
  return (
    <span
      className={cn(
        "inline-flex items-center border px-2 py-0.5 text-sm font-medium",
        failed ? "border-destructive text-destructive" : "border-border text-foreground",
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

interface ValidationReportProps {
  report: ValidationReportData;
  /** Submission status; omit to render the report without an outcome heading. */
  status?: SubmissionStatus;
  className?: string;
}

/**
 * Validation report for a dataset submission. All contributed text (IRIs,
 * messages, values) is rendered as React text nodes, so it is always escaped.
 */
export function ValidationReport({ report, status, className }: ValidationReportProps) {
  const violations = report.shacl?.violations ?? [];
  const namespaceErrors = report.namespace_errors ?? [];
  const existing = report.existing_subjects ?? [];

  return (
    <section aria-label="Validation report" className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Validation report</h2>
        {status ? <SubmissionStatusLabel status={status} /> : null}
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:max-w-sm">
        <div>
          <dt className="text-sm text-muted-foreground">Triples</dt>
          <dd className="text-xl font-semibold">{(report.counts?.triples ?? 0).toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Records</dt>
          <dd className="text-xl font-semibold">{(report.counts?.subjects ?? 0).toLocaleString("en-US")}</dd>
        </div>
      </dl>

      {report.left_out_triples ? (
        <p className="border p-3 text-sm">
          {report.left_out_triples.toLocaleString("en-US")}{" "}
          {report.left_out_triples === 1 ? "triple" : "triples"} will be left out of the graph: private records and
          claims that are never published. The stored file is not changed.
        </p>
      ) : null}

      {report.parse && !report.parse.ok ? (
        <div role="group" aria-label="Syntax error" className="border border-destructive p-3">
          <h3 className="font-medium">
            Turtle syntax error{report.parse.line != null ? ` on line ${report.parse.line}` : ""}
          </h3>
          {report.parse.error ? (
            <pre className="mt-1 whitespace-pre-wrap break-words text-sm">{report.parse.error}</pre>
          ) : null}
        </div>
      ) : null}

      {violations.length > 0 ? <ValidationIssues violations={violations} /> : null}

      {namespaceErrors.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">Identifiers outside the HeritageGraph namespace</h3>
          <ClientPagedList items={namespaceErrors} prefix="outside">
            {(visible) => (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                {visible.map((e, i) => (
                  <li key={i}>
                    <span className="break-all font-mono">{e.subject}</span>: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </ClientPagedList>
        </div>
      ) : null}

      {existing.length > 0 ? (
        <div className="border border-border p-3">
          <h3 className="font-medium">Warning: these records already exist</h3>
          <p className="text-sm text-muted-foreground">
            If this dataset is approved, these existing records will be updated.
          </p>
          <ClientPagedList items={existing} prefix="existing">
            {(visible) => (
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm">
                {visible.map((entry, i) => {
                  const iri = existingSubjectIri(entry);
                  return (
                    <li key={`${iri}-${i}`} className="break-all font-mono">
                      {iri}
                    </li>
                  );
                })}
              </ul>
            )}
          </ClientPagedList>
        </div>
      ) : null}

      {report.conforms && violations.length === 0 && namespaceErrors.length === 0 ? (
        <p className="text-sm">No problems found.</p>
      ) : null}
    </section>
  );
}
