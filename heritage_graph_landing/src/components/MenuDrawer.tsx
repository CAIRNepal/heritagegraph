"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronRight, Menu, X } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { HgIcon } from "@/components/hg-icon";
import { Wordmark } from "@/components/Wordmark";
import { LanguageToggle } from "@/components/header/LanguageToggle";
import { trapTabTarget } from "@/lib/header-search";
import { MENU_GROUPS, type MenuLink } from "@/lib/menu-groups";
import { cn } from "@/lib/utils";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** True when `href` (path part) is the current page or an ancestor of it. */
function isCurrent(pathname: string, href: string) {
  if (/^https?:/.test(href)) return false;
  const path = href.split("?")[0];
  return path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * Menu button plus a left drawer: focus trap, Esc and backdrop close.
 *
 * Two kinds of thing live in the drawer and must never look alike:
 *  - group headings: small tracked caps on a hairline, not interactive;
 *  - destinations: bordered rows with an icon tile and a chevron, so each one
 *    reads as something to press. Categories are a compact two-column grid.
 * The panel is at most 22rem and always leaves a strip of page visible on a
 * phone, so it reads as a drawer over the page (tap the strip to close).
 */
export function MenuDrawer() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const pathname = usePathname() ?? "/";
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
        className="inline-flex h-11 shrink-0 items-center gap-2 border px-3 hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Menu className="h-4 w-4" aria-hidden />
        <span className="label-caps hidden sm:inline">Menu</span>
      </button>
      {open && (
        <div
          data-testid="drawer-backdrop"
          className="menu-backdrop fixed inset-0 z-50 bg-scrim/50"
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
            className="menu-panel flex h-full w-[min(22rem,calc(100vw-3rem))] flex-col border-r bg-background"
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4">
              <Link href="/" onClick={close} aria-label="HeritageGraph home" className="flex min-w-0 items-center gap-2.5">
                <BrandMark className="h-8 w-auto shrink-0" />
                <Wordmark className="truncate text-xl" />
              </Link>
              <button
                ref={closeRef}
                type="button"
                aria-label="Close menu"
                onClick={close}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center border hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <nav aria-label="Site menu" className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
              {MENU_GROUPS.map((g) => (
                <section key={g.title} aria-labelledby={`${id}-${g.title}`} className="pt-5">
                  <h2
                    id={`${id}-${g.title}`}
                    className="label-caps mb-2.5 flex items-center gap-3 text-[0.6875rem] text-muted-foreground after:h-px after:flex-1 after:bg-border"
                  >
                    {g.title}
                  </h2>
                  <ul className={cn(g.compact ? "grid grid-cols-2 gap-1.5" : "flex flex-col gap-1.5")}>
                    {g.links.map((l) => (
                      <li key={l.label}>
                        <MenuRow link={l} compact={g.compact} current={isCurrent(pathname, l.href)} onNavigate={close} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}

              {/* The header hides the language choice below lg; it lives here instead. */}
              <section aria-labelledby={`${id}-names`} className="pt-6 lg:hidden">
                <h2
                  id={`${id}-names`}
                  className="label-caps mb-2.5 flex items-center gap-3 text-[0.6875rem] text-muted-foreground after:h-px after:flex-1 after:bg-border"
                >
                  Record names
                </h2>
                <LanguageToggle />
              </section>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}

interface MenuRowProps {
  link: MenuLink;
  compact?: boolean;
  current: boolean;
  onNavigate: () => void;
}

function MenuRow({ link, compact, current, onNavigate }: MenuRowProps) {
  return (
    <Link
      href={link.href}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      className={cn(
        "group flex min-h-11 items-center gap-3 border bg-surface-low px-2.5 text-sm font-medium transition-colors",
        "hover:border-foreground hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        current && "border-primary bg-primary/5",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-7 shrink-0 items-center justify-center",
          current ? "bg-primary-fill text-primary-fill-foreground" : "bg-background text-teal-ink",
        )}
      >
        <HgIcon name={link.icon} size={16} />
      </span>
      <span className="min-w-0 flex-1 truncate">{link.label}</span>
      {!compact && (
        <ChevronRight
          aria-hidden
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
        />
      )}
    </Link>
  );
}
