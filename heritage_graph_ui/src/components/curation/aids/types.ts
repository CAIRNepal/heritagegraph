export interface ChangesAid {
  show: boolean;
  from_revision: number;
  to_revision: number;
  verdict: string;
  reviewer: string;
  decided_at: string;
  feedback: string;
  changes: {
    key: string;
    label: string;
    kind: "added" | "removed" | "changed";
    before: string | null;
    after: string | null;
  }[];
  unchanged: number;
}

export interface SourceRow {
  id: string;
  name: string;
  kind: string;
  kind_label: string;
  citation: string;
  author: string;
  year: string;
  language: string;
  access_tier: string;
  url: string;
  iiif_manifest_url: string;
  file_name: string;
}

export interface SourcesAid {
  show: boolean;
  claim: {
    name: string;
    record_type: string | null;
    confidence: string;
    values: { label: string; value: string }[];
    description: string;
  };
  citation: string;
  citation_kind: string;
  citation_url: string;
  sources: SourceRow[];
  restricted: number;
}

export interface ConflictsAid {
  show: boolean;
  groups: {
    property: string;
    label: string;
    claims: {
      id: string;
      value: string;
      source: string;
      source_kind: string;
      tier: number | null;
      confidence: string;
      status: string;
      proposed: boolean;
    }[];
  }[];
}

export interface DuplicatesAid {
  show: boolean;
  candidates: {
    ref: string;
    name: string;
    href: string;
    published: boolean;
    reasons: string[];
  }[];
}

export interface CalendarAid {
  show: boolean;
  dates: {
    key: string;
    label: string;
    original: string;
    calendar: "" | "ad" | "bs" | "ns";
    assumed: boolean;
    approximate: boolean;
    equivalents: Record<"ad" | "bs" | "ns", [number, number]> | null;
  }[];
  warnings: { code: string; field?: string }[];
}

export interface SensitivityAid {
  show: boolean;
  signals: { code: string; detail: string }[];
  two_reviewers: boolean;
}

export interface PrecedentsAid {
  show: boolean;
  record_type: string | null;
  tally: Record<string, number>;
  total: number;
  decisions: {
    id: string;
    entity_id: string;
    name: string;
    verdict: string;
    reviewer: string;
    feedback: string;
    reconciliation_note: string;
    verification_method: string;
    decided_at: string;
    shared: string[];
  }[];
}

export interface DossierAid {
  show: boolean;
  record_counts: Record<string, number>;
  records: { entity_id: string; name: string; status: string }[];
  claim_counts: Record<string, number>;
  claims: { id: string; subject: string; label: string; value: string; status: string }[];
}

export interface SessionAid {
  show: boolean;
  basis: "source" | "type";
  record_type: string | null;
  citation: string;
  records: { entity_id: string; name: string; days_waiting: number; state: string | null }[];
}

export interface AgreementAid {
  show: boolean;
  sample: number;
  agreed: number;
  percent: number;
}
