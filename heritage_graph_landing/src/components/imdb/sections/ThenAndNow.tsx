"use client";

import { useState } from "react";

import { Poster } from "@/components/imdb/Poster";
import type { ThenAndNow as ThenAndNowData } from "@/lib/heritage-record";

interface ThenAndNowProps {
  data: ThenAndNowData;
  name: string;
}

/** Before/after comparison. The range input gives native keyboard and touch control. */
export function ThenAndNow({ data, name }: ThenAndNowProps) {
  const [position, setPosition] = useState(50);
  const { before, after } = data;
  return (
    <figure className="space-y-3">
      <div className="relative aspect-video overflow-hidden">
        <Poster name={name} caption={`Now: ${after.caption}`} alt={after.alt} className="absolute inset-0" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}>
          <Poster
            name={name}
            caption={`Then: ${before.caption}`}
            alt={before.alt}
            className="absolute inset-0 from-tertiary to-primary-container"
          />
        </div>
        <div aria-hidden className="absolute inset-y-0 w-0.5 bg-on-scrim" style={{ left: `${position}%` }} />
      </div>
      <label className="flex items-center gap-3 text-sm">
        <span>Then</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="Compare then and now"
          aria-valuetext={`${position}% then`}
          className="flex-1 accent-primary"
        />
        <span>Now</span>
      </label>
      <figcaption className="text-xs text-muted-foreground">
        {data.caption} Then: {before.credit} · {before.licence}. Now: {after.credit} · {after.licence}.
      </figcaption>
    </figure>
  );
}
