"use client";

import { useLayoutText } from "@/lib/use-layout-text";

/** One of the English labels `page-layout` produces (a section title, a category), in the interface language. */
export function LayoutText({ text }: { text: string }) {
  const lt = useLayoutText();
  return <>{lt(text)}</>;
}
