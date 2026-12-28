/**
 * The translation review queue (backend: `apps/translation_review`, ADR 0003).
 *
 * People and machines propose translations of published records; a reviewer
 * accepts or rejects each one. Nothing is published until it is accepted.
 */
import { ApiError, apiFetchJson } from "@/lib/api-client";
import { translationsApiPath } from "@/lib/api-paths";

export type SuggestionStatus = "pending" | "accepted" | "rejected";
export type StatusFilter = SuggestionStatus | "all";
export const STATUS_FILTERS: readonly StatusFilter[] = ["pending", "accepted", "rejected", "all"];

export interface TranslationSuggestion {
  id: string;
  /** Public reference of the record, `hg-<kind>-<pk>`. */
  ref: string;
  record_name: string;
  /** The translated field, for example `description`. */
  slot: string;
  language: string;
  text: string;
  source_language: string;
  source_text: string;
  origin: "human" | "machine";
  engine: string;
  status: SuggestionStatus;
  created_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
}

/** Backend refusal codes a reviewer can meet, each with its own message in `translationReview.errors`. */
export const REVIEW_ERROR_CODES = ["own_suggestion", "source_changed", "not_pending", "forbidden", "not_found"] as const;
export type ReviewErrorCode = (typeof REVIEW_ERROR_CODES)[number];

/** The message key (under `translationReview.errors`) for a failed decision. */
export function reviewErrorKey(error: unknown): ReviewErrorCode | "generic" {
  if (error instanceof ApiError && error.code) {
    const known = REVIEW_ERROR_CODES.find((c) => c === error.code);
    if (known) return known;
  }
  return "generic";
}

function authHeaders(token: string | undefined): HeadersInit {
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function fetchSuggestions(status: StatusFilter, token: string | undefined): Promise<TranslationSuggestion[]> {
  return apiFetchJson<TranslationSuggestion[]>(`${translationsApiPath("suggestions")}/?status=${status}`, {
    headers: authHeaders(token),
  });
}

export function decideSuggestion(
  id: string,
  decision: "accept" | "reject",
  note: string,
  token: string | undefined,
): Promise<TranslationSuggestion> {
  return apiFetchJson<TranslationSuggestion>(`${translationsApiPath("suggestions", id, decision)}/`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ note }),
  });
}

/** Words that differ between two texts are not worth computing; a reviewer reads both. This only says whether the length is plausible. */
export function lengthLooksOff(source: string, translation: string): boolean {
  const a = source.trim().length;
  const b = translation.trim().length;
  if (a === 0 || b === 0) return true;
  const ratio = b / a;
  return ratio < 0.35 || ratio > 3;
}
