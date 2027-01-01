"use client";

import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";

import { getPublicApiUrl } from "@/lib/api-base";
import { ApiError, apiFetchJson } from "@/lib/api-client";

export type AidStatus = "loading" | "ready" | "error" | "forbidden";

export function useReviewAid<T>(entityId: string, aid: string) {
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ status: AidStatus; data: T | null }>({
    status: "loading",
    data: null,
  });

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setState({ status: "loading", data: null });
    const base = getPublicApiUrl().replace(/\/$/, "");
    apiFetchJson<T>(`${base}/data/api/review-aids/${entityId}/${aid}/`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((data) => alive && setState({ status: "ready", data }))
      .catch((error: unknown) => {
        const forbidden = error instanceof ApiError && error.status === 403;
        if (alive) setState({ status: forbidden ? "forbidden" : "error", data: null });
      });
    return () => {
      alive = false;
    };
  }, [entityId, aid, token, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}
