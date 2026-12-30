"use client";

import { createElement, type ReactNode } from "react";

import { InkFigure } from "@/ink/InkFigure";
import { countryName } from "@/lib/countries";
import type { MessageValues } from "@/i18n/translate";
import { useInterfaceLocale, useT } from "@/lib/use-t";

interface TLabelledProps {
  as: "ul" | "aside";
  /** `area.path.to.message` for the aria-label. */
  labelKey: string;
  values?: MessageValues;
  className?: string;
  children: ReactNode;
}

/** A list or aside whose aria-label is translated; lets a server component keep its markup. */
export function TLabelled({ as, labelKey, values, className, children }: TLabelledProps) {
  const t = useT();
  return createElement(as, { "aria-label": t(labelKey, values), className }, children);
}

/** A country name in the visitor's interface language (English in the static HTML). */
export function CountryName({ code }: { code: string }) {
  const locale = useInterfaceLocale();
  return <>{countryName(code, locale)}</>;
}

/** Screen-reader text of one country and category cell, e.g. "monuments in Nepal". */
export function CategoryCellSr({ slug, code }: { slug: string; code: string }) {
  const t = useT("home");
  const locale = useInterfaceLocale();
  return <>{t("countries.cellSr", { category: t(`categoriesLower.${slug}`), name: countryName(code, locale) })}</>;
}

interface HomeFigureProps {
  id: "pagoda" | "stupa";
  altKey: string;
  className?: string;
}

/** An ink figure with a translated description, for the server-rendered home page. */
export function HomeFigure({ id, altKey, className }: HomeFigureProps) {
  const t = useT();
  return <InkFigure id={id} alt={t(altKey)} className={className} />;
}
