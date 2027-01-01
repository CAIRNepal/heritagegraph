"use client";

import {
  IconArrowRight,
  IconGitCompare,
  IconMinus,
  IconPencil,
  IconPlus,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { ChangesAid } from "./types";

const KIND_ICON = { added: IconPlus, removed: IconMinus, changed: IconPencil };

export function ChangesPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.changes");
  const verdicts = useTranslations("reviewAids.verdicts");
  const format = useFormatter();

  return (
    <AidPanel<ChangesAid>
      entityId={entityId}
      aid="changes"
      title={t("title")}
      icon={IconGitCompare}
      className="[column-span:all]"
    >
      {(data) => (
        <div className="space-y-3">
          <p className="text-muted-foreground">
            {t("summary", {
              from: data.from_revision,
              to: data.to_revision,
              reviewer: data.reviewer,
              date: format.dateTime(new Date(data.decided_at), { dateStyle: "medium" }),
              verdict: verdicts(data.verdict),
            })}
          </p>
          {data.feedback ? (
            <blockquote className="border-l-2 border-border pl-3">
              <span className="block text-xs text-muted-foreground">{t("asked")}</span>
              {data.feedback}
            </blockquote>
          ) : null}
          {data.changes.length === 0 ? (
            <p className="border border-warning/50 bg-warning-soft p-3 text-warning-on-soft">
              {t("none")}
            </p>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {data.changes.map((change) => {
                const KindIcon = KIND_ICON[change.kind];
                return (
                  <li
                    key={change.key}
                    className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]"
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <KindIcon className="mt-0.5 size-4 shrink-0 text-brand-teal dark:text-muted-foreground" aria-hidden />
                      <span className="font-medium">{change.label}</span>
                      <AidTag>{t(`kinds.${change.kind}`)}</AidTag>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1">
                      {change.before !== null ? (
                        <span className="text-muted-foreground line-through">
                          <span className="sr-only">{t("before")} </span>
                          {change.before}
                        </span>
                      ) : null}
                      {change.before !== null && change.after !== null ? (
                        <IconArrowRight
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                      ) : null}
                      {change.after !== null ? (
                        <span>
                          <span className="sr-only">{t("after")} </span>
                          {change.after}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">{t("unchanged", { count: data.unchanged })}</p>
        </div>
      )}
    </AidPanel>
  );
}
