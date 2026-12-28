"use client";

import { useT } from "@/lib/use-t";
import type { MessageValues } from "@/i18n/translate";

interface TProps {
  /** `area.path.to.message` */
  k: string;
  values?: MessageValues;
}

/**
 * A translated text node for server components, which cannot call `useT`.
 * It renders English in the static HTML and switches to the visitor's language
 * after hydration, so pages stay statically generated.
 */
export function T({ k, values }: TProps) {
  const t = useT();
  return <>{t(k, values)}</>;
}
