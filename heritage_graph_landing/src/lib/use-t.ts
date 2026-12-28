"use client";

import { useCallback } from "react";

import { translate, translateList, type InterfaceLocale, type MessageValues } from "@/i18n/translate";
import { interfaceLocaleOf } from "@/lib/language-store";
import { useLanguage } from "@/lib/use-language";

/** The interface language the visitor chose. The server renders English. */
export function useInterfaceLocale(): InterfaceLocale {
  return interfaceLocaleOf(useLanguage());
}

/**
 * Translator for client components: `const t = useT(); t("home.hero.title")`.
 * Pass a namespace to shorten keys: `useT("home")` then `t("hero.title")`.
 */
export function useT(namespace?: string) {
  const locale = useInterfaceLocale();
  const full = useCallback((key: string) => (namespace ? `${namespace}.${key}` : key), [namespace]);
  const t = useCallback(
    (key: string, values?: MessageValues) => translate(locale, full(key), values),
    [locale, full],
  );
  const list = useCallback((key: string) => translateList(locale, full(key)), [locale, full]);
  return Object.assign(t, { locale, list });
}
