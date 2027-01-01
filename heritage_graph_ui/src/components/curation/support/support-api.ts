"use client";

import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";

import { ApiError, apiFetch, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";

export interface SupportPerson {
  id: string;
  username: string;
  name: string;
}

export interface SettlementSide {
  id: string;
  reviewer: SupportPerson;
  verdict: string;
  feedback: string;
  internal_note: string;
  created_at: string;
  reason_code: string | null;
  claims?: Record<string, ClaimState>;
}

export interface SupportSummary {
  entity_id: string;
  name: string;
  pending: boolean;
  accepted: boolean;
  viewer_is_author: boolean;
  declaration: { reason: string; created_at: string } | null;
  declarations?: {
    reviewer: SupportPerson;
    reason: string;
    created_at: string;
    withdrawn_at: string | null;
  }[];
  can_decide: { allowed: boolean; code: string; detail: string };
  blind: { first_review_hidden: boolean; approvals_count: number };
  settlement: {
    can_settle: boolean;
    eligible_curators: number;
    decisions: SettlementSide[];
    needs_conflict_handling: boolean;
  } | null;
  escalations: {
    sender: SupportPerson;
    expert: SupportPerson;
    question: string;
    created_at: string;
    to_me: boolean;
  }[];
  following: boolean;
}

export type ClaimState = "supported" | "unsupported" | "not_checked";

export const REASON_CODES = [
  "no_source",
  "source_unsupported",
  "dating_unclear",
  "possible_duplicate",
  "sensitive_content",
  "other",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Fired after any change, so every panel on the page reads the new state. */
const CHANGED = "hg:review-support-changed";

/** Panels mount together and ask for the same thing: share the one request. */
const inFlight = new Map<string, Promise<unknown>>();

function read<T>(url: string, token: string): Promise<T> {
  const key = `${token} ${url}`;
  let request = inFlight.get(key) as Promise<T> | undefined;
  if (!request) {
    request = apiFetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    })
      .then((res) => res.json() as Promise<T>)
      .finally(() => inFlight.delete(key));
    inFlight.set(key, request);
  }
  return request;
}

export type LoadState<T> =
  | { status: "loading" }
  | { status: "forbidden" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

/** Read one review-support resource, again after every change on the page. */
export function useSupportResource<T>(url: string) {
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [state, setState] = useState<{ url: string; load: LoadState<T> } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((n) => n + 1);
    window.addEventListener(CHANGED, bump);
    return () => window.removeEventListener(CHANGED, bump);
  }, []);

  useEffect(() => {
    if (!token) return;
    let live = true;
    read<T>(url, token)
      .then((data) => {
        if (live) setState({ url, load: { status: "ready", data } });
      })
      .catch((err: unknown) => {
        if (!live) return;
        const load: LoadState<T> =
          err instanceof ApiError && err.status === 403
            ? { status: "forbidden" }
            : { status: "error", message: getApiErrorMessage(err) };
        setState({ url, load });
      });
    return () => {
      live = false;
    };
  }, [url, token, version]);

  const load: LoadState<T> = state?.url === url ? state.load : { status: "loading" };
  const retry = useCallback(() => {
    setState(null);
    setVersion((n) => n + 1);
  }, []);
  return { load, retry };
}

export function useSupportSummary(entityId: string) {
  return useSupportResource<SupportSummary>(`${dataApiPath("review-support", entityId)}/`);
}

/** Change something, then tell the page. Throws an `ApiError` on refusal. */
export function useSupportAction() {
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (method: "POST" | "PUT" | "DELETE", url: string, body?: unknown) => {
      setBusy(true);
      setError(null);
      try {
        await apiFetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        inFlight.clear();
        window.dispatchEvent(new Event(CHANGED));
        return true;
      } catch (err) {
        setError(getApiErrorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [token],
  );

  return { run, busy, error };
}
