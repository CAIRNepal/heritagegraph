"use client";

import { layoutTextKey } from "@/lib/page-layout";
import { useT } from "@/lib/use-t";

/**
 * Translates the English labels `page-layout` produces (section titles, anchors,
 * breadcrumb crumbs, category and condition names). Anything else, such as a
 * record's own name, is returned as it is.
 */
export function useLayoutText(): (text: string) => string {
  const t = useT();
  return (text) => {
    const key = layoutTextKey(text);
    return key ? t(key) : text;
  };
}
