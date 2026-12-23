"use client";

import { ArrowRight, BookOpen, PenLine, ScanSearch } from "lucide-react";
import Link from "next/link";

import { useT } from "@/lib/use-t";

const ITEMS = [
  { icon: BookOpen, key: "read", href: "/explore" },
  { icon: PenLine, key: "add", href: "#ways" },
  { icon: ScanSearch, key: "review", href: "#reviewing" },
] as const;

/** The three "where to start" doors in the how-it-works hero. */
export function HeroNav() {
  const t = useT("howItWorks");
  return (
    <nav aria-label={t("hero.navLabel")} className="mt-10 grid gap-px border border-white/25 bg-white/25 md:grid-cols-3">
      {ITEMS.map(({ icon: Icon, key, href }) => {
        const inner = (
          <>
            <Icon aria-hidden className="size-6 shrink-0 text-brand-gold" />
            <span className="min-w-0">
              <span className="block font-serif text-xl">{t(`hero.${key}.title`)}</span>
              <span className="mt-0.5 block text-sm text-hero-foreground/75">{t(`hero.${key}.text`)}</span>
            </span>
            <ArrowRight aria-hidden className="ml-auto size-5 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
          </>
        );
        const cls =
          "group flex items-center gap-4 bg-hero p-5 hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2";
        return href.startsWith("/") ? (
          <Link key={key} href={href} className={cls}>
            {inner}
          </Link>
        ) : (
          <a key={key} href={href} className={cls}>
            {inner}
          </a>
        );
      })}
    </nav>
  );
}
