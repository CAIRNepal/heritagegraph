"use client";

/**
 * Live preview of a contribution as it would appear in the Heritage Atlas.
 *
 * Updates per keystroke so the contributor sees their entity materialize as
 * they type — the IKEA effect (Norton, Mochon, Ariely 2012) and competence
 * feedback (Self-Determination Theory) wrapped in one small card.
 *
 * Purely presentational: no fetch, no side effects, safe to render in any
 * column layout the parent provides.
 */

import { useMemo } from "react";
import { motion } from "framer-motion";
import { useTranslations } from "next-intl";

import type { OntologyClass, OntologyField } from "@/lib/ontology/types";
import { inferRootLabel } from "@/lib/ontology/form-graph";
import { cn } from "@/lib/utils";

interface PreviewCardProps {
  ontologyClass: OntologyClass;
  formData: Record<string, unknown>;
  /** Display name to credit at the bottom; usually session?.user?.name. */
  contributorName?: string | null;
  /** Kept for callers; the card no longer shows its own percentage. */
  progressPercent?: number;
  /**
   * The questions the contributor is answering, in form order and with their
   * contributor-facing labels. When given, every one is listed, filled or not,
   * so skipped questions stay visible.
   */
  fields?: OntologyField[];
  /** Jump to a question from its row in the list. */
  onFieldClick?: (fieldKey: string) => void;
}

const MAX_DESC_CHARS = 220;
const MAX_CHIPS = 4;

/** Pull a short, human-readable string from a form value of unknown shape. */
function stringify(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((v) => stringify(v))
      .filter((s): s is string => Boolean(s));
    return parts.length ? parts.slice(0, 3).join(" · ") : null;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    // A map point: { lat: "27.7172", lng: "85.3240" }. Both parts must be set.
    if ("lat" in obj || "lng" in obj) {
      const lat = String(obj.lat ?? "").trim();
      const lng = String(obj.lng ?? "").trim();
      if (!lat || !lng) return null;
      const short = (n: string) => {
        const num = Number(n.replace(",", "."));
        return Number.isFinite(num) ? num.toFixed(4) : n;
      };
      return `${short(lat)}, ${short(lng)}`;
    }
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name.trim();
    if (typeof obj.label === "string" && obj.label.trim()) return obj.label.trim();
    if (typeof obj.title === "string" && obj.title.trim()) return obj.title.trim();
    if (typeof obj.id === "string" || typeof obj.id === "number") {
      return `#${String(obj.id)}`;
    }
  }
  return null;
}

function inferDescription(
  ontologyClass: OntologyClass,
  formData: Record<string, unknown>
): string | null {
  const prefer = ["description", "note", "abstract", "summary", "biography"];
  for (const key of prefer) {
    const v = formData[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  for (const f of ontologyClass.fields) {
    if (f.type !== "textarea") continue;
    if (f.key === "name" || f.key === "title") continue;
    const v = formData[f.key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** Pick interesting *non-name, non-description* fields to render as chips. */
function selectChipFields(
  ontologyClass: OntologyClass,
  formData: Record<string, unknown>
): Array<{ field: OntologyField; display: string }> {
  const skip = new Set(["name", "title", "description", "note", "summary", "biography"]);
  const out: Array<{ field: OntologyField; display: string }> = [];
  for (const f of ontologyClass.fields) {
    if (skip.has(f.key)) continue;
    const v = formData[f.key];
    const display = stringify(v);
    if (!display) continue;
    out.push({ field: f, display });
    if (out.length >= MAX_CHIPS) break;
  }
  return out;
}

export function OntologyFormPreviewCard({
  ontologyClass,
  formData,
  contributorName,
  fields,
  onFieldClick,
}: PreviewCardProps) {
  const t = useTranslations("contribute.preview");
  const rootLabel = useMemo(
    () => inferRootLabel(ontologyClass, formData) ?? null,
    [ontologyClass, formData]
  );
  const description = useMemo(
    () => inferDescription(ontologyClass, formData),
    [ontologyClass, formData]
  );
  const chips = useMemo(
    () => selectChipFields(ontologyClass, formData),
    [ontologyClass, formData]
  );

  const isEmpty = !rootLabel && !description && chips.length === 0;
  const fieldRows = useMemo(
    () =>
      (fields ?? []).map((field) => {
        const raw = formData[field.key];
        // Show a choice by the label on its card, not its stored value.
        const option =
          typeof raw === "string" ? field.options?.find((o) => o.value === raw) : undefined;
        return { field, display: option ? option.label : stringify(raw) };
      }),
    [fields, formData]
  );
  const filledCount = fieldRows.filter((r) => r.display).length;

  return (
    <motion.aside
      // Reveal the preview softly so it doesn't compete with the form.
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="border border-border bg-card"
      aria-label="Live preview of your contribution"
    >
      {/* Top strip: class chip + PREVIEW tag */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          {ontologyClass.label}
        </span>
        <span className="bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary dark:bg-primary/10 dark:text-primary">
          Preview
        </span>
      </div>

      {/* Body */}
      <div className="space-y-3 px-4 py-4">
        <div>
          <h3
            className={cn(
              "text-lg font-semibold leading-tight",
              rootLabel
                ? "text-foreground"
                : "italic text-muted-foreground"
            )}
          >
            {rootLabel ?? "Your contribution"}
          </h3>
          <div className="mt-1.5 h-0.5 w-12 bg-gradient-to-r from-hero-from via-hero-to to-hero-to" />
        </div>

        {description ? (
          <p className="line-clamp-4 text-sm leading-relaxed text-muted-foreground">
            {description.length > MAX_DESC_CHARS
              ? description.slice(0, MAX_DESC_CHARS).trimEnd() + "…"
              : description}
          </p>
        ) : isEmpty ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Start typing — this is how your contribution will appear in the
            knowledge graph.
          </p>
        ) : null}

        {fieldRows.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium text-muted-foreground">
              {t("filledCount", { filled: filledCount, total: fieldRows.length })}
            </p>
            <ul className="max-h-[45vh] divide-y divide-border/60 overflow-y-auto border-y border-border/60">
              {fieldRows.map(({ field, display }) => {
                const row = (
                  <>
                    <span className="min-w-0 text-muted-foreground">{field.label}</span>
                    <span
                      className={cn(
                        "min-w-0 truncate text-right",
                        display ? "font-medium text-foreground" : "italic text-muted-foreground/80"
                      )}
                    >
                      {display ?? t("notFilled")}
                    </span>
                  </>
                );
                const rowClass =
                  "grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-2 py-1.5 text-left text-xs";
                return (
                  <li key={field.key}>
                    {onFieldClick ? (
                      <button
                        type="button"
                        onClick={() => onFieldClick(field.key)}
                        className={cn(
                          rowClass,
                          "outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        )}
                        title={t("jumpTo", { label: field.label })}
                      >
                        {row}
                      </button>
                    ) : (
                      <div className={rowClass}>{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : chips.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {chips.map(({ field, display }) => (
              <span
                key={field.key}
                className="inline-flex max-w-[14rem] items-center gap-1 truncate bg-muted px-2 py-0.5 text-xs text-foreground"
                title={`${field.label}: ${display}`}
              >
                <span className="text-muted-foreground">{field.label}:</span>
                <span className="font-medium truncate">{display}</span>
              </span>
            ))}
          </div>
        ) : null}

        {isEmpty ? (
          <p className="bg-primary/10 px-2.5 py-1.5 text-[11px] text-primary dark:bg-primary/10 dark:text-primary">
            Tip · Begin with a name. The rest will follow.
          </p>
        ) : null}
      </div>

      {/* Footer: attribution. Progress is shown once, by the form's own
          completeness meter and the question counter, not repeated here. */}
      {contributorName ? (
        <div className="border-t border-border/60 px-4 py-3">
          <p className="text-[11px] text-muted-foreground">
            Contributed by <span className="font-medium">{contributorName}</span>
          </p>
        </div>
      ) : null}
    </motion.aside>
  );
}
