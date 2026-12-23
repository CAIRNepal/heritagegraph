import { IntlMessageFormat } from "intl-messageformat";

import { MESSAGES, type Messages } from "./messages";

export type InterfaceLocale = "en" | "tr";
export const INTERFACE_LOCALES: readonly InterfaceLocale[] = ["en", "tr"];
export type MessageValues = Record<string, string | number | boolean | Date | null | undefined>;

function lookup(locale: InterfaceLocale, key: string): string | undefined {
  const [area, ...path] = key.split(".");
  let node: unknown = (MESSAGES[locale] as Record<string, Messages>)[area];
  for (const part of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Messages)[part];
  }
  return typeof node === "string" ? node : undefined;
}

const formats = new Map<string, IntlMessageFormat>();

/**
 * One message, formatted. `key` is `area.path.to.message`. A key missing from
 * the locale falls back to English, and one missing from English is returned
 * as is, so a gap shows up on the page instead of throwing.
 */
export function translate(locale: InterfaceLocale, key: string, values?: MessageValues): string {
  const source = lookup(locale, key) ?? lookup("en", key);
  if (source === undefined) return key;
  if (!values && !/[{<]/.test(source)) return source;
  const cacheKey = `${locale}\u0000${key}`;
  let format = formats.get(cacheKey);
  if (!format) {
    try {
      format = new IntlMessageFormat(source, locale);
    } catch {
      return source;
    }
    formats.set(cacheKey, format);
  }
  const out = format.format(values as Record<string, string | number>);
  return typeof out === "string" ? out : String(out);
}

/** A message list, e.g. paragraphs or bullet points, as stored under one key. */
export function translateList(locale: InterfaceLocale, key: string): string[] {
  const [area, ...path] = key.split(".");
  const read = (l: InterfaceLocale): unknown => {
    let node: unknown = (MESSAGES[l] as Record<string, Messages>)[area];
    for (const part of path) {
      if (node === null || typeof node !== "object") return undefined;
      node = (node as Messages)[part];
    }
    return node;
  };
  const found = read(locale);
  const list = Array.isArray(found) ? found : read("en");
  return Array.isArray(list) ? (list as string[]) : [];
}
