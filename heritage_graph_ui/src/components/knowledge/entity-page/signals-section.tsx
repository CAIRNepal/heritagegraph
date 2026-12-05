import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { SignalsSectionData } from "./types";

interface SignalsSectionProps {
  data: SignalsSectionData;
}

export function SignalsSection({ data }: SignalsSectionProps) {
  const t = useTranslations("entityPage");
  return (
    <section aria-labelledby="entity-signals" className="space-y-2">
      <h2 id="entity-signals" className="text-sm font-semibold text-muted-foreground">
        {t("signals.heading")}
      </h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {data.items.map((item) => (
          <li key={item.key} className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">
              {t.has(`signals.${item.key}`) ? t(`signals.${item.key}`) : item.key}
            </span>
            <Badge variant="outline">{item.label}</Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
