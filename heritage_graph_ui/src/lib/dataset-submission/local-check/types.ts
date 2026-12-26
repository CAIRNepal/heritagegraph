import type { ValidationReportData } from "../types";

/** The parts of GET dataset-submissions/rules/ the local check uses. */
export interface UploadRules {
  resource_ns: string;
  accepted_namespaces: string[];
  max_bytes: number;
  max_triples: number;
}

/** A problem with the file as a whole; the server refuses these outright. */
export type FileProblem =
  | { code: "tooLarge"; limit: number }
  | { code: "tooManyTriples"; limit: number }
  | { code: "notTurtle"; format: string };

export type CheckStage = "reading" | "parsing" | "shapes";

export type LocalCheckResult =
  | { kind: "passed" | "failed"; report: ValidationReportData; problem?: undefined }
  | { kind: "failed"; problem: FileProblem; report?: undefined }
  /** The check could not run here; the server still checks the upload. */
  | { kind: "unavailable" };

export interface WorkerRequest {
  file: Blob;
  rules: UploadRules;
  shapes: string;
}

export type WorkerMessage =
  | { type: "stage"; stage: CheckStage }
  | { type: "result"; result: LocalCheckResult };
