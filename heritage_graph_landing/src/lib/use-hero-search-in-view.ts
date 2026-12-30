"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** Attribute a page puts on its own main search, so the header can step aside for it. */
export const HERO_SEARCH_ATTR = "data-hero-search";
const HERO_SELECTOR = `[${HERO_SEARCH_ATTR}]`;

/** Height of the sticky header: the hero only counts as visible once it clears the bar. */
const HEADER_HEIGHT_PX = 64;

/** Pages that carry a hero search. Used so the server render already hides the header's search there. */
const HERO_PATHS = new Set(["/", "/explore"]);

/**
 * True while the page's own search (`[data-hero-search]`) is on screen. The header hides its search
 * then, so a visitor never sees two search bars at once; scroll past it and the header's returns.
 * Pages without a hero search always get false, so the header search stays.
 */
export function useHeroSearchInView(): boolean {
  const pathname = usePathname();
  // Start from the route, not from false: on the home page the first paint already has one search.
  const [inView, setInView] = useState(() => HERO_PATHS.has(pathname));

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setInView(false);
      return;
    }
    let intersection: IntersectionObserver | null = null;
    let mutation: MutationObserver | null = null;

    function watch(el: Element) {
      intersection = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
        rootMargin: `-${HEADER_HEIGHT_PX}px 0px 0px 0px`,
      });
      intersection.observe(el);
    }

    const el = document.querySelector(HERO_SELECTOR);
    if (el) {
      watch(el);
    } else if (HERO_PATHS.has(pathname)) {
      // Arriving client-side (the logo from another page): the route has changed but the page's
      // hero has not rendered yet. Keep the header search hidden and wait for it to mount.
      setInView(true);
      mutation = new MutationObserver(() => {
        const late = document.querySelector(HERO_SELECTOR);
        if (!late) return;
        mutation?.disconnect();
        mutation = null;
        watch(late);
      });
      mutation.observe(document.body, { childList: true, subtree: true });
    } else {
      setInView(false);
    }
    return () => {
      intersection?.disconnect();
      mutation?.disconnect();
    };
  }, [pathname]);

  return inView;
}

/** Focus the page's own search input; false when the page has none. */
export function focusHeroSearch(): boolean {
  const input = document.querySelector<HTMLInputElement>(`${HERO_SELECTOR} input`);
  if (!input) return false;
  input.focus();
  return true;
}
