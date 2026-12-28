"use client";

import { useT } from "@/lib/use-t";

interface ApiNavProps {
  items: { id: string; titleKey: string }[];
}

export function ApiNav({ items }: ApiNavProps) {
  const t = useT();
  return (
    <nav aria-label={t("apiDocs.page.nav")} className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {items.map((e) => (
        <a key={e.id} href={`#${e.id}`} className="hover:underline">
          {t(e.titleKey)}
        </a>
      ))}
    </nav>
  );
}
