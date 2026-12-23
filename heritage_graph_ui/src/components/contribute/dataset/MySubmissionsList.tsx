"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { fetchMySubmissions } from "@/lib/dataset-submission/api";
import type { DatasetSubmissionListItem } from "@/lib/dataset-submission/types";

import { SubmissionStatusLabel } from "./ValidationReport";
import { useLocale } from "next-intl";
import { formatDateTime } from "@/lib/format";

export function formatDate(iso: string, locale?: string): string {
  // Callers outside a component may omit the locale; <html lang> follows the interface locale.
  const lang = locale ?? (typeof document !== "undefined" ? document.documentElement.lang : "");
  return formatDateTime(lang || "en", iso, iso);
}

export function MySubmissionsList() {
  const locale = useLocale();
  const { data: session } = useSession();
  const [rows, setRows] = useState<DatasetSubmissionListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const token = session?.accessToken;

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchMySubmissions(token)
      .then((r) => {
        if (!cancelled) setRows(r);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">My dataset submissions</h1>
        <Link href="/contribute/dataset" className="text-sm underline">
          Upload a dataset
        </Link>
      </header>

      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>Could not load your submissions. Try again later.</AlertDescription>
        </Alert>
      ) : rows === null ? (
        <p className="text-sm text-muted-foreground">Loading your submissions…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No dataset submissions yet.{" "}
          <Link href="/contribute/dataset" className="underline">
            Upload a dataset
          </Link>{" "}
          to get started.
        </p>
      ) : (
        <ul className="flex flex-col divide-y border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="flex flex-col">
                <Link href={`/contribute/dataset/${r.id}`} className="font-medium underline">
                  {r.title}
                </Link>
                <span className="text-sm text-muted-foreground">{formatDate(r.created_at, locale)}</span>
              </div>
              <SubmissionStatusLabel status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
