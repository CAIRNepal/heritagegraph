"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { IconAlertTriangle } from "@tabler/icons-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatDate } from "@/components/contribute/dataset/MySubmissionsList";
import { fetchModerationQueue, fetchSubmission } from "@/lib/dataset-submission/api";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import { needsExistingAcknowledgement } from "@/lib/dataset-submission/report";
import type { DatasetSubmissionListItem } from "@/lib/dataset-submission/types";

interface RowFlags {
  existing: boolean;
  sensitive: boolean;
}

/**
 * Moderator queue. The queue endpoint's rows carry no warning data, so each
 * row's detail is fetched to compute the markers; a failed lookup just leaves
 * that row without a marker (the detail page always shows the warnings).
 */
export function ModerationQueue() {
  const t = useTranslations("datasetModeration");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const [rows, setRows] = useState<DatasetSubmissionListItem[] | null>(null);
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const [flags, setFlags] = useState<Record<string, RowFlags>>({});

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchModerationQueue(token)
      .then((q) => {
        if (cancelled) return;
        setRows(q.items);
        setCount(q.count);
        for (const item of q.items) {
          fetchSubmission(token, item.id)
            .then((d) => {
              if (cancelled) return;
              setFlags((prev) => ({
                ...prev,
                [item.id]: {
                  existing: needsExistingAcknowledgement(d.validation_report ?? {}),
                  sensitive: Boolean(d.contains_sensitive),
                },
              }));
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </header>

      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{t("loadError")}</AlertDescription>
        </Alert>
      ) : rows === null ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm">{t("empty")}</p>
      ) : (
        <>
          <div className="overflow-x-auto border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50">
                <tr>
                  {(["title", "institution", "contributor", "submitted", "records", "status", "flags"] as const).map(
                    (c) => (
                      <th key={c} scope="col" className="p-2 font-medium">
                        {t(`cols.${c}`)}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => {
                  const f = flags[r.id];
                  return (
                    <tr key={r.id}>
                      <td className="p-2">
                        <Link href={`/moderation/${r.id}`} className="font-medium underline">
                          {r.title}
                        </Link>
                      </td>
                      <td className="p-2">{r.institution}</td>
                      <td className="p-2">{r.contributor}</td>
                      <td className="p-2">{formatDate(r.created_at)}</td>
                      <td className="p-2">{r.subject_count}</td>
                      <td className="p-2">{STATUS_LABELS[r.status] ?? r.status}</td>
                      <td className="p-2">
                        <ul className="flex flex-col gap-1">
                          {f?.sensitive ? (
                            <li className="flex items-center gap-1">
                              <IconAlertTriangle className="size-4" aria-hidden="true" />
                              <span>{t("flagSensitive")}</span>
                            </li>
                          ) : null}
                          {f?.existing ? (
                            <li className="flex items-center gap-1">
                              <IconAlertTriangle className="size-4" aria-hidden="true" />
                              <span>{t("flagExisting")}</span>
                            </li>
                          ) : null}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {count > rows.length ? (
            <p className="text-sm text-muted-foreground">{t("showingFirst", { shown: rows.length, count })}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
