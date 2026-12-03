"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";

import { MenuDrawer } from "@/components/MenuDrawer";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchCombobox } from "@/components/landing/SearchCombobox";
import { APP_URL } from "@/lib/config";
import { isTypingTarget } from "@/lib/header-search";

import { LanguageToggle } from "./LanguageToggle";
import { MobileSearchSheet } from "./MobileSearchSheet";
import { SavedLink } from "./SavedLink";

/** Sticky site header: menu, logo, scoped search, saved, language, theme, sign in. */
export function Header() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      const input = searchRef.current;
      // The inline search is display:none on small screens, so open the sheet there.
      const hidden = !!input && input.getClientRects().length === 0;
      if (hidden && window.matchMedia?.("(max-width: 767px)").matches) {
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
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="HeritageGraph home">
          <Image src="/logo.svg" alt="" width={32} height={32} priority />
          <span className="hidden font-serif text-xl tracking-tight sm:inline">HeritageGraph</span>
        </Link>
        <div className="hidden min-w-0 flex-1 md:block md:max-w-xl">
          <SearchCombobox inputRef={searchRef} />
        </div>
        <div className="ml-auto flex items-center gap-2 md:gap-3">
          <button
            type="button"
            aria-label="Open search"
            onClick={() => setSheetOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center border hover:border-foreground md:hidden"
          >
            <Search className="size-4" aria-hidden />
          </button>
          <SavedLink />
          <LanguageToggle />
          <ThemeToggle />
          <a
            href={APP_URL}
            className="label-caps hidden bg-foreground px-4 py-2.5 text-background hover:bg-primary-container hover:text-primary-foreground sm:inline-block"
          >
            Sign in
          </a>
        </div>
      </div>
      {sheetOpen && <MobileSearchSheet onClose={() => setSheetOpen(false)} />}
    </header>
  );
}
