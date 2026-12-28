"use client";

import { SectionFrame as Frame } from "@/components/imdb/sections/SectionFrame";
import type { LayoutSection } from "@/lib/page-layout";
import { useLayoutText } from "@/lib/use-layout-text";

interface SectionFrameProps {
  section: LayoutSection;
  aside?: string;
  children: React.ReactNode;
}

/** A record-page section whose layout title is shown in the interface language. */
export function SectionFrame({ section, aside, children }: SectionFrameProps) {
  const lt = useLayoutText();
  return (
    <Frame id={section.id} title={lt(section.title)} aside={aside}>
      {children}
    </Frame>
  );
}
