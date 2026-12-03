import { cn } from "@/lib/utils";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import {
  existingSubjectIri,
  groupViolations,
  propertyLabel,
} from "@/lib/dataset-submission/report";
import type { SubmissionStatus, ValidationReportData } from "@/lib/dataset-submission/types";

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
  const groups = groupViolations(violations);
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
          <dd className="text-xl font-semibold">{report.counts?.triples ?? 0}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Records</dt>
          <dd className="text-xl font-semibold">{report.counts?.subjects ?? 0}</dd>
        </div>
      </dl>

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

      {groups.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="font-medium">Problems found in {groups.length === 1 ? "1 record" : `${groups.length} records`}</h3>
          {groups.map((group) => (
            <div
              key={group.focusNode}
              role="group"
              aria-label={`Record ${group.focusNode}`}
              className="border p-3"
            >
              <p className="break-all font-mono text-sm">{group.focusNode}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {group.violations.map((v, i) => (
                  <li key={i}>
                    <strong>{propertyLabel(v.path)}</strong>: {v.message}
                    {v.value ? <span className="text-muted-foreground"> (value: {v.value})</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {namespaceErrors.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">Identifiers outside the HeritageGraph namespace</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {namespaceErrors.map((e, i) => (
              <li key={i}>
                <span className="break-all font-mono">{e.subject}</span>: {e.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {existing.length > 0 ? (
        <div className="border border-border p-3">
          <h3 className="font-medium">Warning: these records already exist</h3>
          <p className="text-sm text-muted-foreground">
            If this dataset is approved, these existing records will be updated.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {existing.map((entry, i) => {
              const iri = existingSubjectIri(entry);
              return (
                <li key={`${iri}-${i}`} className="break-all font-mono">
                  {iri}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {report.conforms && groups.length === 0 && namespaceErrors.length === 0 ? (
        <p className="text-sm">No problems found.</p>
      ) : null}
    </section>
  );
}
