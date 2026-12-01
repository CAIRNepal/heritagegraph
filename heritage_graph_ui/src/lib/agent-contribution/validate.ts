import {
  ALLOWED_BUNDLE_FILES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  REQUIRED_BUNDLE_FILE,
} from "./constants";

export type PrecheckIssue =
  | { code: "empty" }
  | { code: "too_many"; max: number }
  | { code: "too_large"; maxMb: number }
  | { code: "name_not_allowed"; name: string }
  | { code: "duplicate_name"; name: string }
  | { code: "missing_bundle"; name: string }
  | { code: "zip_mixed" };

export function baseName(file: File): string {
  const n = file.name.split(/[\\/]/).pop();
  return n || file.name;
}

export function isZip(file: File): boolean {
  return baseName(file).toLowerCase().endsWith(".zip");
}

/** Client-side pre-checks mirroring the backend limits. */
export function precheckFiles(files: File[]): PrecheckIssue[] {
  if (files.length === 0) return [{ code: "empty" }];
  const issues: PrecheckIssue[] = [];
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > MAX_UPLOAD_BYTES) {
    issues.push({ code: "too_large", maxMb: MAX_UPLOAD_BYTES / (1024 * 1024) });
  }
  const zips = files.filter(isZip);
  if (zips.length > 0) {
    if (files.length > 1) issues.push({ code: "zip_mixed" });
    return issues;
  }
  if (files.length > MAX_UPLOAD_FILES) {
    issues.push({ code: "too_many", max: MAX_UPLOAD_FILES });
  }
  const allowed = new Set<string>(ALLOWED_BUNDLE_FILES);
  const seen = new Set<string>();
  for (const f of files) {
    const n = baseName(f);
    if (!allowed.has(n)) issues.push({ code: "name_not_allowed", name: n });
    else if (seen.has(n)) issues.push({ code: "duplicate_name", name: n });
    seen.add(n);
  }
  if (!seen.has(REQUIRED_BUNDLE_FILE)) {
    issues.push({ code: "missing_bundle", name: REQUIRED_BUNDLE_FILE });
  }
  return issues;
}
