"use client";

import { IconGavel, IconInbox, IconUserQuestion } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

import { dataApiPath } from "@/lib/api-paths";
import { FilterChip } from "@/components/filter-chip";

import { useSupportResource, type SupportPerson } from "./support-api";
import { EmptyNote, Loaded } from "./support-shell";

export interface Assigned {
  escalated: {
    entity_id: string;
    name: string;
    sender: SupportPerson;
    question: string;
  }[];
  to_settle: { entity_id: string; name: string }[];
}

type Tab = "escalated" | "to_settle";

/** Features 12 and 15: records waiting on this reviewer by name. */
export function AssignedToMe() {
  const t = useTranslations("reviewSupport");
  const { load, retry } = useSupportResource<Assigned>(`${dataApiPath("review-support", "assigned")}/`);
  const [picked, setTab] = useState<Tab | null>(null);

  // Most days nothing is addressed to this reviewer: leave the queue alone.
  if (load.status === "loading") return null;

  return (
    <Loaded load={load} retry={retry}>
      {(data) => {
        if (!data.escalated.length && !data.to_settle.length) return null;
        const tab = picked ?? (data.escalated.length ? "escalated" : "to_settle");
        const rows: { entity_id: string; name: string; detail?: string }[] =
          tab === "escalated"
            ? data.escalated.map((r) => ({
                ...r,
                detail: t("assigned.question", { sender: r.sender.name, question: r.question }),
              }))
            : data.to_settle;
        const RowIcon = tab === "escalated" ? IconUserQuestion : IconGavel;
        return (
          <section aria-labelledby="assigned-title" className="space-y-3 border border-border bg-card p-4">
            <h2 id="assigned-title" className="font-serif text-xl font-semibold">{t("assigned.title")}</h2>
            <div className="flex flex-wrap gap-2">
              <FilterChip
                icon={IconUserQuestion}
                active={tab === "escalated"}
                count={data.escalated.length}
                onClick={() => setTab("escalated")}
              >
                {t("assigned.escalated")}
              </FilterChip>
              <FilterChip
                icon={IconGavel}
                active={tab === "to_settle"}
                count={data.to_settle.length}
                onClick={() => setTab("to_settle")}
              >
                {t("assigned.toSettle")}
              </FilterChip>
            </div>
            {rows.length === 0 ? (
              <EmptyNote icon={IconInbox}>
                {t(tab === "escalated" ? "assigned.noEscalated" : "assigned.noSettle")}
              </EmptyNote>
            ) : (
              <ul className="divide-y divide-border border border-border bg-card">
                {rows.map((row) => (
                  <li key={row.entity_id} className="relative flex items-start gap-3 p-4 hover:bg-muted/50">
                    <RowIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <Link
                        href={`/curation/review/${row.entity_id}`}
                        className="font-medium break-words text-foreground after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {row.name || t("assigned.untitled")}
                      </Link>
                      {row.detail ? (
                        <p className="text-sm break-words text-muted-foreground">{row.detail}</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      }}
    </Loaded>
  );
}
