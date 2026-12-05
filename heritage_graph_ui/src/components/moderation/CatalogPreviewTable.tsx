"use client";

import { useTranslations } from "next-intl";

import type { CatalogPreviewEntry } from "@/lib/dataset-submission/types";

interface CatalogPreviewTableProps {
  entries: CatalogPreviewEntry[];
}

/** Records that approval would create or update in the public catalog. Text is escaped React text. */
export function CatalogPreviewTable({ entries }: CatalogPreviewTableProps) {
  const t = useTranslations("datasetModeration");

  return (
    <section aria-labelledby="ds-preview" className="flex flex-col gap-2">
      <h2 id="ds-preview" className="text-lg font-semibold">
        {t("previewHeading")}
      </h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("previewIntro")}</p>
          <div className="overflow-x-auto border">
            <table aria-label={t("previewHeading")} className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50">
                <tr>
                  <th scope="col" className="p-2 font-medium">
                    {t("previewLabel")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {t("previewKey")}
                  </th>
                  <th scope="col" className="p-2 font-medium">
                    {t("previewAction")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {entries.map((e, i) => (
                  <tr key={`${e.iri}-${i}`}>
                    <td className="p-2">{e.label}</td>
                    <td className="p-2 font-mono">{e.key}</td>
                    <td className="p-2 font-medium">
                      {e.action === "update" ? t("actionUpdate") : t("actionCreate")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
