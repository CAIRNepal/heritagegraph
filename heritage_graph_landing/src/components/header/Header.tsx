"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Search } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { replayBrandMotion } from "@/lib/brand-motion";
import { Wordmark } from "@/components/Wordmark";
import { MenuDrawer } from "@/components/MenuDrawer";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchCombobox } from "@/components/landing/SearchCombobox";
import { APP_URL } from "@/lib/config";
import { isTypingTarget } from "@/lib/header-search";
import { focusHeroSearch, useHeroSearchInView } from "@/lib/use-hero-search-in-view";

import { LanguageToggle } from "./LanguageToggle";
import { MobileSearchSheet } from "./MobileSearchSheet";
import { SavedLink } from "./SavedLink";

/** Sticky site header: menu, logo, scoped search, saved, language, theme, curator access. */
export function Header() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // On the home page the hero already carries a search; the bar's steps aside while it is on screen.
  const heroInView = useHeroSearchInView();
  const heroInViewRef = useRef(heroInView);
  heroInViewRef.current = heroInView;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      if (heroInViewRef.current && focusHeroSearch()) return;
      const input = searchRef.current;
      // The inline search is display:none on small screens, so open the sheet there.
      const hidden = !!input && input.getClientRects().length === 0;
      if (hidden && window.matchMedia?.("(max-width: 1023px)").matches) {
        setSheetOpen(true);
      } else {
        input?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 md:gap-4 md:px-8">
        <MenuDrawer />
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          aria-label="HeritageGraph home"
          onPointerEnter={(e) => replayBrandMotion(e.currentTarget)}
          onFocus={(e) => replayBrandMotion(e.currentTarget)}
        >
          <BrandMark animated className="h-9 w-auto" />
          <Wordmark className="hidden text-2xl leading-none sm:inline" />
        </Link>
        {/* Fades out (and leaves the tab order) while the page's own search is visible; the space stays so nothing shifts. */}
        <div
          inert={heroInView}
          aria-hidden={heroInView || undefined}
          className={`hidden min-w-0 flex-1 transition-opacity duration-200 motion-reduce:transition-none lg:block lg:max-w-xl ${heroInView ? "pointer-events-none opacity-0" : "opacity-100"}`}
        >
          <SearchCombobox inputRef={searchRef} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            aria-label="Open search"
            onClick={() => setSheetOpen(true)}
            hidden={heroInView}
            className="inline-flex h-11 w-11 items-center justify-center border hover:border-foreground lg:hidden"
          >
            <Search className="size-4" aria-hidden />
          </button>
          <SavedLink />
          {/* Below lg the language choice lives in the menu drawer, so the bar keeps room for the mark. */}
          <div className="hidden lg:block">
            <LanguageToggle />
          </div>
          <ThemeToggle />
          {/* The curator app is a separate site: open it in its own tab so the archive stays open. */}
          <a
            href={APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="label-caps hidden h-11 items-center gap-2 bg-primary-fill px-4 text-primary-fill-foreground hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:inline-flex"
          >
            Curator access
            <ExternalLink className="size-3.5" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </div>
      {sheetOpen && <MobileSearchSheet onClose={() => setSheetOpen(false)} />}
    </header>
  );
}
