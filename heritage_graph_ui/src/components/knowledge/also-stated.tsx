"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { getPublicApiUrl } from "@/lib/api-base";

interface Statement {
  source: string;
  institution: string;
  licence: string;
  licence_url: string;
  citation: string;
  facts: { label: string; value: string }[];
}

interface AlsoStatedProps {
  /** The record's public reference, `hg-<kind>-<pk>`. */
  recordRef: string;
}

const isWebAddress = (value: string) => /^https?:\/\/\S+$/i.test(value);

function Linked({ href, children }: { href: string; children: string }) {
  if (!isWebAddress(href)) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
      {children}
    </a>
  );
}

/**
 * What other datasets say of a published record, each under its own licence, apart from
 * the record's fields. Shows nothing when the public record has no such statements.
 */
export function AlsoStated({ recordRef }: AlsoStatedProps) {
  const t = useTranslations("alsoStated");
  const [statements, setStatements] = useState<Statement[]>([]);

  useEffect(() => {
    let current = true;
    setStatements([]);
    fetch(`${getPublicApiUrl()}/api/v1/cidoc/public/records/${encodeURIComponent(recordRef)}/`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { also_stated?: Statement[] } | null) => {
        if (current) setStatements(data?.also_stated ?? []);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [recordRef]);

  if (statements.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-5xl space-y-3 border-t border-border pt-4">
      <h3 className="font-serif text-lg font-semibold">{t("heading")}</h3>
      <p className="text-sm text-muted-foreground">{t("note")}</p>
      {statements.map((s, i) => (
        <article key={`${s.source}-${i}`} className="border border-dashed border-border">
          <header className="space-y-1 border-b border-dashed border-border bg-muted p-3 text-sm">
            <h4 className="break-words font-medium">{s.source}</h4>
            {s.institution && <p className="text-muted-foreground">{s.institution}</p>}
            <p>
              {t("licence")} <Linked href={s.licence_url}>{s.licence}</Linked>
            </p>
          </header>
          <dl className="divide-y divide-border text-sm">
            {s.facts.map((f) => (
              <div key={f.label} className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
                  <Linked href={f.value}>{f.value}</Linked>
                </dd>
              </div>
            ))}
          </dl>
          {s.citation && (
            <p className="whitespace-pre-line border-t border-dashed border-border p-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {s.citation}
            </p>
          )}
        </article>
      ))}
    </section>
  );
}
