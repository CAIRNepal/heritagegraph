import { useTranslations } from "next-intl";
import type { FactsSectionData } from "./types";

interface FactsSectionProps {
  data: FactsSectionData;
}

export function FactsSection({ data }: FactsSectionProps) {
  const t = useTranslations("entityPage");
  return (
    <section aria-labelledby="entity-facts" className="space-y-3">
      <h2 id="entity-facts" className="font-serif text-lg font-semibold text-foreground">
        {t("facts.heading")}
      </h2>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.items.map((fact) => (
          <div key={fact.field} className="min-w-0 border-b border-border pb-2">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t.has(`facts.fields.${fact.field}`) ? t(`facts.fields.${fact.field}`) : fact.label}
            </dt>
            <dd className="mt-0.5 break-words text-sm text-foreground">{fact.display}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
