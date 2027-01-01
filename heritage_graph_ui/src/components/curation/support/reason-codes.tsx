"use client";

import { IconTag, IconTags } from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { dataApiPath } from "@/lib/api-paths";
import { formatDay } from "@/lib/contribution-stage";

import {
  REASON_CODES,
  useSupportAction,
  useSupportResource,
} from "./support-api";
import { ActionError, EmptyNote, Loaded, SupportSection } from "./support-shell";

const NONE = "none";

/** Optional reason code; also for a decision form, which sends `reason_code`. */
export function ReasonCodeSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("reviewSupport");
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label ?? t("reasons.label")}
      </label>
      <Select
        value={value || NONE}
        onValueChange={(next) => onChange(next === NONE ? "" : next)}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="h-11! w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t("reasons.none")}</SelectItem>
          {REASON_CODES.map((code) => (
            <SelectItem key={code} value={code}>
              {t(`reasons.codes.${code}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface DecisionRow {
  id: string;
  reviewer: { name: string };
  verdict: "accept" | "accept_with_edits" | "request_changes" | "reject" | "escalate";
  created_at: string;
  mine: boolean;
  reason_code: string | null;
  made_before_declaration: boolean;
}

/** Feature 16: the decisions so far, each with the reason stored beside it. */
export function DecisionReasonsPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const locale = useLocale();
  const { load, retry } = useSupportResource<DecisionRow[]>(`${dataApiPath("review-support", entityId, "reasons")}/`);
  const { run, busy, error } = useSupportAction();

  return (
    <Loaded load={load} retry={retry}>
      {(rows) => (
        <SupportSection icon={IconTags} title={t("reasons.title")} description={t("reasons.description")}>
          {rows.length === 0 ? (
            <EmptyNote icon={IconTag}>{t("reasons.empty")}</EmptyNote>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {rows.map((row) => (
                <li key={row.id} className="space-y-2 p-3 text-sm">
                  <p className="text-foreground">
                    <span className="font-medium">{row.reviewer.name}</span>
                    {" · "}
                    {t(`verdicts.${row.verdict}`)}
                    <span className="text-muted-foreground">
                      {" · "}
                      {formatDay(locale, row.created_at)}
                    </span>
                  </p>
                  {row.made_before_declaration ? (
                    <p className="inline-block border border-warning bg-warning-soft px-2 py-0.5 text-xs text-warning-on-soft">
                      {t("interest.madeBefore")}
                    </p>
                  ) : null}
                  {row.mine ? (
                    <ReasonCodeSelect
                      label={t("reasons.yours")}
                      value={row.reason_code ?? ""}
                      disabled={busy}
                      onChange={(code) =>
                        run("PUT", `${dataApiPath("review-support", "decisions", row.id, "reason")}/`, { reason_code: code })
                      }
                    />
                  ) : row.reason_code ? (
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <IconTag aria-hidden className="size-4" />
                      {t(`reasons.codes.${row.reason_code}`)}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <ActionError message={error} />
        </SupportSection>
      )}
    </Loaded>
  );
}
