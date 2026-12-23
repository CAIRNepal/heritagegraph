"use client";

import { useEffect } from "react";

import { languageInfo } from "@/lib/languages";
import { useInterfaceLocale } from "@/lib/use-t";

/** Keeps <html lang> and dir in step with the interface language the visitor chose. */
export function LocaleSync() {
  const locale = useInterfaceLocale();
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = languageInfo(locale).dir;
  }, [locale]);
  return null;
}
