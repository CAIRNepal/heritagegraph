"use client";

import { useT } from "@/lib/use-t";
import type { LabelledValue } from "@/lib/heritage-record";

interface CatalogueProps {
  rows: LabelledValue[];
  sources?: string[];
}

/** Labelled data rows, used for the catalogue record and conservation data. */
export function Catalogue({ rows, sources = [] }: CatalogueProps) {
  const t = useT("recordSections");
  const all = sources.length > 0 ? [...rows, { label: t("catalogue.sources"), value: sources.join(" · ") }] : rows;
  return (
    <dl className="divide-y border">
      {all.map((d) => (
        <div key={d.label} className="grid grid-cols-1 gap-1 p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="label-caps text-muted-foreground">{d.label}</dt>
          <dd className="min-w-0 break-words">{d.value}</dd>
        </div>
      ))}
    </dl>
  );
}
