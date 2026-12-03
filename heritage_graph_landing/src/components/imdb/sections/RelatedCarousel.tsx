"use client";

import Link from "next/link";
import { useRef } from "react";

import { Poster } from "@/components/imdb/Poster";
import type { HeritageRecord } from "@/lib/heritage-record";
import { carouselKeyAction, type CarouselAction } from "@/lib/carousel";

interface RelatedCarouselProps {
  items: HeritageRecord[];
  label?: string;
}

/**
 * Scroll-snap carousel. Touch works natively via scrolling; arrow buttons and
 * the Left/Right/Home/End keys move it when the track has focus.
 */
export function RelatedCarousel({ items, label = "Related objects" }: RelatedCarouselProps) {
  const track = useRef<HTMLUListElement>(null);

  function move(action: CarouselAction) {
    const el = track.current;
    if (!el) return;
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    if (action === "first") el.scrollTo({ left: 0, behavior });
    else if (action === "last") el.scrollTo({ left: el.scrollWidth, behavior });
    else el.scrollBy({ left: (action === "next" ? 1 : -1) * el.clientWidth * 0.8, behavior });
  }

  return (
    <div className="relative" role="region" aria-roledescription="carousel" aria-label={label}>
      <button
        type="button"
        aria-label="Previous"
        onClick={() => move("prev")}
        className="absolute left-0 top-1/3 z-10 border bg-background px-3 py-2 hover:text-accent"
      >
        <span aria-hidden>&lsaquo;</span>
      </button>
      <ul
        ref={track}
        tabIndex={0}
        aria-label={`${label} list`}
        onKeyDown={(e) => {
          const action = carouselKeyAction(e.key);
          if (!action) return;
          e.preventDefault();
          move(action);
        }}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        {items.map((r) => (
          <li key={r.slug} className="w-40 shrink-0 snap-start border bg-surface-low">
            <Link href={`/heritage/${r.slug}`} className="group block">
              <Poster name={r.name} className="aspect-[2/3] w-full" />
              <p className="line-clamp-2 p-3 font-serif leading-5 group-hover:text-accent">{r.name}</p>
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        aria-label="Next"
        onClick={() => move("next")}
        className="absolute right-0 top-1/3 z-10 border bg-background px-3 py-2 hover:text-accent"
      >
        <span aria-hidden>&rsaquo;</span>
      </button>
    </div>
  );
}
