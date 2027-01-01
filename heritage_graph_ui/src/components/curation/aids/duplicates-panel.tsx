"use client";

import { IconCopy } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { DuplicatesAid } from "./types";

export function DuplicatesPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.duplicates");
  return (
    <AidPanel<DuplicatesAid>
      entityId={entityId}
      aid="duplicates"
      title={t("title")}
      hint={t("hint")}
      icon={IconCopy}
    >
      {(data) => (
        <ul className="divide-y divide-border">
          {data.candidates.map((candidate) => (
            <li key={candidate.ref} className="space-y-1 py-2 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={candidate.href}
                  target="_blank"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  {candidate.name}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {candidate.published ? t("published") : t("waiting")}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {candidate.reasons.map((reason) => (
                  <AidTag key={reason}>{reason}</AidTag>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </AidPanel>
  );
}
