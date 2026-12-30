import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { languageInfo, textDirection } from "@/lib/languages";
import type { HeaderSectionData } from "./types";

interface HeaderSectionProps {
  data: HeaderSectionData;
}

export function HeaderSection({ data }: HeaderSectionProps) {
  const t = useTranslations("entityPage");
  return (
    <header aria-labelledby="entity-title" className="space-y-3">
      <h1
        id="entity-title"
        className="break-words font-serif text-2xl font-semibold leading-snug tracking-tight text-foreground sm:text-3xl"
      >
        {data.name}
      </h1>
      {data.alternate_names.length > 0 ? (
        <div>
          <h2 className="sr-only">{t("alternateNames")}</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {data.alternate_names.map((alt) => (
              <li key={alt.lang}>
                <abbr
                  title={languageInfo(alt.lang).name}
                  className="mr-1.5 text-xs uppercase tracking-wide no-underline"
                >
                  {alt.lang}
                </abbr>
                {/* <bdi> isolates right-to-left names (Ottoman) inside the left-to-right page. */}
                <bdi lang={alt.lang} dir={alt.dir ?? textDirection(alt.lang)}>
                  {alt.value}
                </bdi>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.chips.length > 0 ? (
        <ul aria-label={t("types")} className="flex flex-wrap gap-2">
          {data.chips.map((chip) => (
            <li key={`${chip.field}:${chip.label}`}>
              <Badge variant="secondary">{chip.label}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </header>
  );
}
