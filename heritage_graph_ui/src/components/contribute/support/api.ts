"use client";

import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";

import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, isApiError } from "@/lib/api-client";

export function supportUrl(path: string): string {
  return `${getPublicApiUrl().replace(/\/$/, "")}/api/v1/contribute-support/${path}`;
}

export function useToken(): string | undefined {
  return (useSession().data as { accessToken?: string } | null)?.accessToken;
}

/** JSON body, multipart body or none, with the signed-in token. */
export function request<T>(token: string | undefined, path: string, method = "GET", body?: object | FormData) {
  const json = body !== undefined && !(body instanceof FormData);
  return apiFetchJson<T>(supportUrl(path), {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : json ? JSON.stringify(body) : (body as FormData),
  });
}

export type LoadState<T> =
  | { status: "loading"; data: null }
  | { status: "ready"; data: T }
  | { status: "denied"; data: null }
  | { status: "error"; data: null };

export function failureOf(error: unknown): "denied" | "error" {
  return isApiError(error) && (error.status === 403 || error.status === 404) ? "denied" : "error";
}

/**
 * Loads once the token is there; `reload` fetches again and keeps what is shown.
 * With `anonymous`, a visitor who is not signed in loads what the public may see.
 */
export function useLoad<T>(path: string | null, { anonymous = false } = {}) {
  const token = useToken();
  const signedOut = useSession().status === "unauthenticated";
  const ready = Boolean(token) || (anonymous && signedOut);
  const [state, setState] = useState<LoadState<T>>({ status: "loading", data: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setState({ status: "loading", data: null });
  }, [path]);

  useEffect(() => {
    if (!ready || path === null) return;
    let live = true;
    request<T>(token, path).then(
      (data) => live && setState({ status: "ready", data }),
      (e: unknown) => live && setState({ status: failureOf(e), data: null }),
    );
    return () => {
      live = false;
    };
  }, [ready, token, path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload, token };
}

/** The first readable message in a refused request, by field. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error) || error.status !== 400 || !error.body || typeof error.body !== "object") return {};
  return Object.fromEntries(
    Object.entries(error.body as Record<string, unknown>).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(" ") : typeof value === "object" ? JSON.stringify(value) : String(value),
    ]),
  );
}
