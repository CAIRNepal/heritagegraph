"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { EMPTY_SOURCE_ANSWER, type SourceAnswer } from "@/components/contribute/source-prompt";
import { CaptureWays } from "@/components/contribute/support/links";
import { HgIcon, type HgIconName } from "@/components/hg-icon";

import { BookCitationHelper } from "./book-citation";
import { DateAids } from "./date-fields";

const TOOLS: [string, HgIconName, string][] = [
  ["gaps", "search", "/contribute/gaps"],
  ["nearby", "map", "/contribute/nearby"],
  ["record", "oral-history", "/contribute/data-source?type=oral_history"],
  ["elder", "community", "/contribute/ask-an-elder"],
  ["offline", "download", "/contribute/offline"],
  ["thenNow", "history", "/contribute/then-and-now"],
  ["used", "graph", "/contribute/where-used"],
  ["statement", "provenance", "/contribute/statement"],
];

export function FieldKit() {
  const t = useTranslations("contributeAids.kit");
  const [date, setDate] = useState("");
  const [source, setSource] = useState<SourceAnswer>(EMPTY_SOURCE_ANSWER);

  return (
    <div className="space-y-8">
      <ul className="grid gap-px border border-border bg-border sm:grid-cols-2">
        {TOOLS.map(([key, icon, href]) => (
          <li key={key}>
            <Link href={href} className="flex h-full min-h-11 items-start gap-3 bg-card p-4 hover:bg-muted">
              <span className="flex size-11 shrink-0 items-center justify-center bg-primary/10 text-primary">
                <HgIcon name={icon} className="size-6" />
              </span>
              <span>
                <span className="block font-medium">{t(`${key}.title`)}</span>
                <span className="block text-sm text-muted-foreground">{t(`${key}.hint`)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <CaptureWays />

      <section className="space-y-3" aria-labelledby="kit-date">
        <h2 id="kit-date" className="font-serif text-xl font-semibold">{t("dateTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("dateHint")}</p>
        <DateAids onChange={setDate} />
        {date ? <p className="text-sm" role="status">{t("copyThis")} <span className="select-all font-mono">{date}</span></p> : null}
      </section>

      <section className="space-y-3" aria-labelledby="kit-book">
        <h2 id="kit-book" className="font-serif text-xl font-semibold">{t("bookTitle")}</h2>
        <BookCitationHelper value={source} onChange={setSource} />
        {source.citation ? (
          <p className="text-sm" role="status">{t("copyThis")} <span className="select-all">{source.citation}</span></p>
        ) : null}
      </section>
    </div>
  );
}
