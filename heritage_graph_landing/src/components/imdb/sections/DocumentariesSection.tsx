"use client";

import { MediaFigure } from "@/components/imdb/sections/MediaFigure";
import type { MediaItem } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface DocumentariesSectionProps {
  items: MediaItem[];
  name: string;
}

/** Audiovisual grid. Playback is not wired yet, so items are labelled as coming soon. */
export function DocumentariesSection({ items, name }: DocumentariesSectionProps) {
  const t = useT("recordSections");
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {items.map((m) => (
        <li key={m.id}>
          <MediaFigure item={m} name={name} />
          <p className="label-caps mt-1 text-outline">
            {m.kind === "audio" ? t("documentaries.audio") : t("documentaries.video")} · {t("documentaries.comingSoon")}
          </p>
        </li>
      ))}
    </ul>
  );
}
