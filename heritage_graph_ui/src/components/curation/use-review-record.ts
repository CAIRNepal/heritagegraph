"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath, legacyDataApiPath } from "@/lib/api-paths";

import type { QueuePosition, ReviewRecord } from "./review-data";
import { queueApiQuery, type QueueView } from "./review-queue-params";

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}`, Accept: "application/json" };
}

/**
 * One record with everything a reviewer needs. Depends on the token's value,
 * not the session object: NextAuth replaces that on every tab focus, and a
 * refetch would throw away the reviewer's place. `delay` lets a reviewer hold
 * down j without a request per row.
 */
export function useReviewRecord(
  id: string | null,
  token: string | undefined,
  fallbackError: string,
  delay = 0,
) {
  const [state, setState] = useState<{ id: string; record?: ReviewRecord; error?: string } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!id || !token) return;
    const controller = new AbortController();
    const load = () =>
      apiFetchJson<ReviewRecord>(`${legacyDataApiPath("review-workspace", id)}/`, {
        headers: authHeaders(token),
        signal: controller.signal,
      })
        .then((record) => {
          if (!controller.signal.aborted) setState({ id, record });
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) setState({ id, error: getApiErrorMessage(err, fallbackError) });
        });
    const timer = window.setTimeout(load, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [id, token, fallbackError, delay, version]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const retry = useCallback(() => {
    setState(null);
    reload();
  }, [reload]);
  const current = state?.id === id ? state : null;
  return { record: current?.record ?? null, error: current?.error ?? null, reload, retry };
}

/** Neighbours in the queue, read once per record so they survive its decision. */
export function useQueuePosition(id: string, view: QueueView, token: string | undefined) {
  const [state, setState] = useState<{ id: string; position: QueuePosition } | null>(null);
  const query = queueApiQuery(view).toString();

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiFetchJson<QueuePosition>(`${dataApiPath("review-queue", id, "position")}/?${query}`, {
      headers: authHeaders(token),
      signal: controller.signal,
    })
      .then((position) => {
        if (!controller.signal.aborted) setState({ id, position });
      })
      .catch(() => {
        // The record can be reviewed without knowing its neighbours.
        if (!controller.signal.aborted) setState(null);
      });
    return () => controller.abort();
  }, [id, query, token]);

  return state?.id === id ? state.position : null;
}
