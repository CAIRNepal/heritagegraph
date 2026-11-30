"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { APP_URL, CATEGORIES, exploreHref } from "@/lib/config";

export function MobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="Toggle menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 w-9 items-center justify-center border hover:border-foreground"
      >
        {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
      </button>
      {open && (
        <nav
          aria-label="Categories"
          className="absolute inset-x-0 top-16 flex flex-col gap-1 border-b bg-background px-5 py-4"
        >
          {CATEGORIES.map((c) => (
            <Link
              key={c.slug}
              href={exploreHref(c.slug)}
              onClick={() => setOpen(false)}
              className="py-2 text-sm hover:text-accent"
            >
              {c.label}
            </Link>
          ))}
          <a
            href={APP_URL}
            className="label-caps mt-2 bg-foreground px-5 py-3 text-center text-background sm:hidden"
          >
            Curator access
          </a>
        </nav>
      )}
    </div>
  );
}
