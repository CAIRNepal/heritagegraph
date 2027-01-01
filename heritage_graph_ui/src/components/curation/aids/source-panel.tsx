"use client";

import { IconExternalLink, IconFile, IconHelpCircle, IconQuote } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { HgIcon, type HgIconName } from "@/components/hg-icon";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { SourceRow, SourcesAid } from "./types";

const KIND_ICON: Record<string, HgIconName> = {
  archival: "manuscript",
  field_survey: "map",
  oral_history: "oral-history",
  image: "artifact",
  pdf: "manuscript",
  published: "manuscript",
  inscription: "history",
  web: "language",
};

const QUESTIONS = ["first", "second", "third"] as const;

function SourceQuestions({ kinds }: { kinds: string[] }) {
  const t = useTranslations("reviewAids.questions");
  return (
    <div className="space-y-2">
      <h4 className="flex items-center gap-2 font-medium">
        <IconHelpCircle className="size-4 text-brand-teal dark:text-muted-foreground" aria-hidden />
        {t("title")}
      </h4>
      {kinds.map((kind) => (
        <details key={kind} open={kinds.length === 1} className="border border-border p-3">
          <summary className="cursor-pointer">{t(`kinds.${kind}.name`)}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {QUESTIONS.map((q) => (
              <li key={q}>{t(`kinds.${kind}.${q}`)}</li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

function ExternalLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
    >
      <IconExternalLink className="size-4 shrink-0" aria-hidden />
      {label}
    </a>
  );
}

function SourceCard({ source }: { source: SourceRow }) {
  const t = useTranslations("reviewAids.sources");
  const byline = [source.author, source.year, source.language].filter(Boolean).join(" · ");
  return (
    <li className="space-y-2 border border-border p-3">
      <div className="flex items-start gap-2">
        <HgIcon name={KIND_ICON[source.kind] ?? "provenance"} className="mt-0.5 size-5 shrink-0" />
        <div className="min-w-0">
          <p className="font-medium">{source.name}</p>
          {byline ? <p className="text-xs text-muted-foreground">{byline}</p> : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {source.kind_label ? <AidTag>{source.kind_label}</AidTag> : null}
        {source.access_tier !== "public" ? (
          <AidTag tone="warning">{source.access_tier.replaceAll("_", " ")}</AidTag>
        ) : null}
      </div>
      {source.citation && source.citation !== source.name ? <p>{source.citation}</p> : null}
      {source.url || source.iiif_manifest_url ? (
        <div className="flex flex-wrap gap-4">
          {source.url ? <ExternalLink href={source.url} label={t("open")} /> : null}
          {source.iiif_manifest_url ? (
            <ExternalLink href={source.iiif_manifest_url} label={t("manifest")} />
          ) : null}
        </div>
      ) : null}
      {source.file_name ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <IconFile className="size-4 shrink-0" aria-hidden />
          {t("file", { name: source.file_name })}
        </p>
      ) : null}
    </li>
  );
}

export function SourcePanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.sources");
  return (
    <AidPanel<SourcesAid>
      entityId={entityId}
      aid="sources"
      title={t("title")}
      hint={t("hint")}
      icon={IconQuote}
      className="[column-span:all]"
    >
      {(data) => {
        const kinds = [
          ...new Set([data.citation_kind, ...data.sources.map((s) => s.kind)].filter(Boolean)),
        ];
        const nothing = !data.citation && data.sources.length === 0 && !data.restricted;
        return (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-3">
              <h4 className="font-medium">{t("claim")}</h4>
              <div className="border border-border bg-muted/40 p-3">
                <p className="font-serif text-lg font-semibold">{data.claim.name}</p>
                <p className="text-xs text-muted-foreground">
                  {data.claim.record_type}
                  {data.claim.confidence
                    ? ` · ${t("confidence", { value: data.claim.confidence })}`
                    : null}
                </p>
                {data.claim.description ? <p className="mt-2">{data.claim.description}</p> : null}
                {data.claim.values.map((row) => (
                  <p key={row.label} className="mt-1">
                    <span className="text-muted-foreground">{row.label}: </span>
                    {row.value}
                  </p>
                ))}
              </div>
              <SourceQuestions kinds={kinds.length ? kinds : ["unknown"]} />
            </div>
            <div className="min-w-0 space-y-3">
              <h4 className="font-medium">{t("evidence")}</h4>
              {data.citation ? (
                <blockquote className="border-l-2 border-border pl-3">
                  <span className="block text-xs text-muted-foreground">{t("typed")}</span>
                  {data.citation}
                  {data.citation_url ? (
                    <span className="block">
                      <ExternalLink href={data.citation_url} label={t("open")} />
                    </span>
                  ) : null}
                </blockquote>
              ) : null}
              {data.sources.length ? (
                <ul className="space-y-2">
                  {data.sources.map((source) => (
                    <SourceCard key={source.id} source={source} />
                  ))}
                </ul>
              ) : null}
              {data.restricted ? (
                <p className="text-muted-foreground">{t("restricted", { count: data.restricted })}</p>
              ) : null}
              {nothing ? (
                <p className="border border-warning/50 bg-warning-soft p-3 text-warning-on-soft">
                  {t("none")}
                </p>
              ) : null}
            </div>
          </div>
        );
      }}
    </AidPanel>
  );
}
