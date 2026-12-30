"use client";

import { APP_URL } from "@/lib/config";
import type { Reflection } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface ReflectionsProps {
  reflections: Reflection[];
}

/** Visitor reflections: words only, no ratings. Contributing happens in the main app. */
export function Reflections({ reflections }: ReflectionsProps) {
  const t = useT("recordSections");
  return (
    <div className="space-y-4">
      <ul className="space-y-4">
        {reflections.map((r) => (
          <li key={r.title} className="border bg-surface-low p-5">
            <h3 className="font-serif text-xl">{r.title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{r.body}</p>
            <p className="mt-3 text-xs text-outline">
              {r.author} · {r.date}
            </p>
          </li>
        ))}
      </ul>
      <a
        href={`${APP_URL}/contribute`}
        className="inline-block bg-primary-fill px-4 py-2 text-sm text-primary-fill-foreground hover:bg-primary-container"
      >
        {t("reflections.contribute")}
      </a>
    </div>
  );
}
