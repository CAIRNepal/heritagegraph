"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Menu, X } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { LanguageToggle } from "@/components/header/LanguageToggle";
import { trapTabTarget } from "@/lib/header-search";
import { MENU_GROUPS } from "@/lib/menu-groups";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Menu button plus full-height drawer: focus trap, Esc and backdrop close. */
export function MenuDrawer() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab" || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const target = trapTabTarget({
      index: items.indexOf(document.activeElement as HTMLElement),
      count: items.length,
      shift: e.shiftKey,
    });
    if (target !== null) {
      e.preventDefault();
      items[target].focus();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 shrink-0 items-center gap-2 border px-3 hover:border-foreground"
      >
        <Menu className="h-4 w-4" aria-hidden />
        <span className="label-caps hidden sm:inline">Menu</span>
      </button>
      {open && (
        <div
          data-testid="drawer-backdrop"
          className="fixed inset-0 z-50 bg-scrim/50"
          onClick={close}
          onKeyDown={onKeyDown}
        >
          <div
            ref={panelRef}
            id={id}
            role="dialog"
            aria-modal="true"
            aria-label="Site menu"
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-sm overflow-y-auto border-r bg-background p-6"
          >
            <div className="mb-6 flex items-center justify-between">
              <span className="flex items-center gap-2.5">
                <BrandMark className="h-9 w-auto" />
                <span className="font-serif text-xl tracking-tight">HeritageGraph</span>
              </span>
              <button
                ref={closeRef}
                type="button"
                aria-label="Close menu"
                onClick={close}
                className="inline-flex h-11 w-11 items-center justify-center border hover:border-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <nav aria-label="Site menu" className="flex flex-col gap-6">
              {MENU_GROUPS.map((g) => (
                <section key={g.title}>
                  <h2 className="label-caps mb-2 text-muted-foreground">{g.title}</h2>
                  <ul className="flex flex-col">
                    {g.links.map((l) => (
                      <li key={l.label}>
                        <Link href={l.href} onClick={close} className="block py-2 text-sm hover:underline">
                          {l.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </nav>
            {/* The header hides the language choice below md; it lives here instead. */}
            <section className="mt-8 border-t pt-6 lg:hidden">
              <h2 className="label-caps mb-3 text-muted-foreground">Record names</h2>
              <LanguageToggle />
            </section>
          </div>
        </div>
      )}
    </>
  );
}
