"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";

import { EntitySearch } from "@/components/contribute/entity-search";
import { Button } from "@/components/ui/button";
import { apiFetchJson } from "@/lib/api-client";
import { getPublicApiUrl } from "@/lib/api-base";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { cn } from "@/lib/utils";

import { ListSkeleton, LoadError, PrintArea, authed, tap, useAuthedData } from "./common";
import { sheetQuestions } from "./logic";

const SHEET_KINDS = ["festival", "structure", "monument", "ritual", "guthi"] as const;

function Lines({ count }: { count: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-8 border-b border-border print:border-current" />
      ))}
    </div>
  );
}

export function ElderSheet() {
  const t = useTranslations("contributeAids.elder");
  const tk = useTranslations("contributeAids.kinds");
  const { getOntologyClass } = useOntology();
  const [kind, setKind] = useState<(typeof SHEET_KINDS)[number]>("festival");
  const [picked, setPicked] = useState<{ id: string | number; name: string } | null>(null);
  const ontologyClass = getOntologyClass(kind);
  const endpoint = ontologyClass?.apiEndpoint ?? "";

  const load = useCallback(
    (token: string) =>
      apiFetchJson<Record<string, unknown>>(
        `${getPublicApiUrl().replace(/\/$/, "")}${endpoint}${picked?.id}/`,
        authed(token),
      ),
    [endpoint, picked],
  );
  const { data, error, loading, retry } = useAuthedData(picked && endpoint ? load : null);

  const questions = ontologyClass
    ? sheetQuestions(ontologyClass.fields.filter((f) => f.key !== "name"), data)
    : [];

  return (
    <div className="space-y-4">
      <div className="space-y-3 border border-border bg-card p-4 print:hidden">
        <label className="block space-y-1 text-sm font-medium">
          {t("kindLabel")}
          <select className={cn(tap, "block w-full border border-input bg-background px-2 text-base sm:text-sm")}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as (typeof SHEET_KINDS)[number]);
              setPicked(null);
            }}>
            {SHEET_KINDS.map((k) => (
              <option key={k} value={k}>{tk(k)}</option>
            ))}
          </select>
        </label>
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("record")}</p>
          <EntitySearch key={kind} label="" endpoint={endpoint} value={picked}
            onSelect={(s) => setPicked(s ? { id: s.id, name: s.name } : null)} placeholder={t("recordPlaceholder")} />
        </div>
        <Button type="button" className={tap} disabled={loading} onClick={() => window.print()}>{t("print")}</Button>
      </div>

      {loading ? <ListSkeleton rows={3} /> : null}
      {error ? <LoadError error={error} onRetry={retry} /> : null}
      {!loading ? (
        <PrintArea>
          <article className="space-y-5 border border-border bg-card p-4 sm:p-6 print:border-0 print:bg-transparent print:p-0">
            <header className="space-y-1 border-b border-border pb-3">
              <h2 className="font-serif text-2xl font-semibold">{picked ? picked.name : t("blankTitle", { kind: tk(kind) })}</h2>
              <p className="text-sm">{t("sheetIntro")}</p>
              <p className="pt-3 text-sm">{t("speaker")}</p>
              <Lines count={1} />
              <p className="pt-2 text-sm">{t("agreed")}</p>
              <Lines count={1} />
            </header>
            <ol className="list-decimal space-y-4 pl-5">
              {!picked ? (
                <li className="break-inside-avoid">
                  <p className="font-medium">{t("nameQuestion")}</p>
                  <Lines count={1} />
                </li>
              ) : null}
              {questions.map(({ field, missing }) => (
                <li key={field.key} className="break-inside-avoid">
                  <p className="font-medium">{t("question", { field: field.label })}</p>
                  {field.help ? <p className="text-sm text-muted-foreground">{field.help}</p> : null}
                  {missing ? <p className="text-sm font-medium text-primary">{t("missing")}</p> : null}
                  <Lines count={2} />
                </li>
              ))}
              <li className="break-inside-avoid">
                <p className="font-medium">{t("howKnow")}</p>
                <Lines count={2} />
              </li>
            </ol>
          </article>
        </PrintArea>
      ) : null}
    </div>
  );
}
