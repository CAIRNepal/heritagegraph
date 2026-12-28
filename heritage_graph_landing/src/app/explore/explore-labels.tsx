"use client";

import type { ReactNode } from "react";
import type { MessageValues } from "@/i18n/translate";
import { useT } from "@/lib/use-t";

interface LabelledProps {
  as: "nav" | "ul" | "section" | "aside";
  /** Message key of the aria-label, e.g. `explore.nav.category`. */
  labelKey: string;
  /** Values for the message's placeholders. */
  values?: MessageValues;
  className?: string;
  children: ReactNode;
}

/** A landmark whose aria-label follows the interface language (the page itself is a server component). */
export function Labelled({ as: Tag, labelKey, values, className, children }: LabelledProps) {
  const t = useT();
  return (
    <Tag aria-label={t(labelKey, values)} className={className}>
      {children}
    </Tag>
  );
}

/** The explore search field: label, placeholder and button text follow the interface language. */
export function ExploreSearchField({ defaultValue, children }: { defaultValue: string; children: ReactNode }) {
  const t = useT("explore");
  return (
    <>
      {children}
      <label htmlFor="explore-q" className="sr-only">
        {t("search.label")}
      </label>
      <input
        id="explore-q"
        name="q"
        defaultValue={defaultValue}
        placeholder={t("search.placeholder")}
        className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-none placeholder:text-muted-foreground"
      />
    </>
  );
}
