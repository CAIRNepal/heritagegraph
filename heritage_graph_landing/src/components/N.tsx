"use client";

import { useInterfaceLocale } from "@/lib/use-t";

const INTL: Record<string, string> = { en: "en-US", tr: "tr-TR" };

/** A number grouped the way the interface language writes it (1,234 / 1.234). */
export function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(INTL[locale] ?? "en-US").format(value);
}

export function N({ value }: { value: number }) {
  return <>{formatCount(value, useInterfaceLocale())}</>;
}
