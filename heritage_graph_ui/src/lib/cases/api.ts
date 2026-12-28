/** Client for /api/v1/cases/ (spec 012). A token is only needed to read a case still in review. */

import { apiFetchJson, apiUrl } from '@/lib/api-client';

export type Assessment = 'agreed' | 'contested' | 'weak';
export type Stance = 'supports' | 'contradicts' | 'open';

export interface CaseCitation {
  source: string;
  locator: string;
}

export interface CaseSource {
  id: string;
  title: string;
  author: string;
  year: string;
  access: 'direct' | 'reported';
  via?: string;
  url?: string;
  standpoint: string;
  caution: string;
}

export interface CasePerson {
  id: string;
  name: string;
  role: string;
  outcome: string;
  citations: CaseCitation[];
}

export interface CaseStep {
  when: string;
  text: string;
  citations: CaseCitation[];
}

export interface CaseAccount extends CaseCitation {
  stance: Stance;
  says: string;
}

export interface CaseClaim {
  id: string;
  text: string;
  assessment: Assessment;
  reason: string;
  accounts: CaseAccount[];
}

export interface CaseSummary {
  slug: string;
  status: 'in_review' | 'published';
  title: string;
  date_label: string;
  place: string;
  summary: string;
  claim_count: number;
  source_count: number;
}

export interface CaseFile extends Omit<CaseSummary, 'claim_count' | 'source_count'> {
  question: string;
  sources: CaseSource[];
  people: CasePerson[];
  sequence: CaseStep[];
  claims: CaseClaim[];
  conclusion: { text: string; citations: CaseCitation[] }[];
}

const init = (token?: string): RequestInit => (token ? { headers: { Authorization: `Bearer ${token}` } } : {});

export async function fetchCases(token?: string): Promise<CaseSummary[]> {
  const body = await apiFetchJson<{ results: CaseSummary[] }>(apiUrl('/api/v1/cases/'), init(token));
  return body.results;
}

export const fetchCase = (slug: string, token?: string) =>
  apiFetchJson<CaseFile>(apiUrl(`/api/v1/cases/${encodeURIComponent(slug)}/`), init(token));
