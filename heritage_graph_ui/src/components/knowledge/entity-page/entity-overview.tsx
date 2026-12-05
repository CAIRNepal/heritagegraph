import { useTranslations } from "next-intl";
import { renderSection, SECTION_COMPONENTS } from "./section-map";
import type { EntityPagePayload } from "./types";

interface EntityOverviewProps {
  page: EntityPagePayload;
}

/** The public, server-rendered overview: every section the page action returned. */
export function EntityOverview({ page }: EntityOverviewProps) {
  const t = useTranslations("entityPage");
  const renderable = page.sections.filter((s) => SECTION_COMPONENTS[s.type]);
  const header = renderable.find((s) => s.type === "header");
  const body = renderable.filter((s) => s.type !== "header");

  return (
    <article aria-label={t("overviewLabel")} className="mx-auto w-full max-w-5xl space-y-6">
      {header ? renderSection(header) : null}
      {body.length > 0 ? (
        body.map((section) => renderSection(section))
      ) : (
        <p className="border border-dashed border-border p-4 text-sm text-muted-foreground">
          {t("empty")}
        </p>
      )}
    </article>
  );
}
