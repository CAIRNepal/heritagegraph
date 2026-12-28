"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { readTrail, type ReturnTrail } from "@/lib/return-trail";

/** On a record opened from a profile, the way back to the same tab, page and filters. */
export function ReturnLink() {
  const t = useTranslations("profileTabs");
  const pathname = usePathname();
  const [trail, setTrail] = useState<ReturnTrail | null>(null);

  useEffect(() => {
    const saved = readTrail();
    setTrail(saved && pathname?.split("/").includes(saved.recordId) ? saved : null);
  }, [pathname]);

  if (!trail) return null;
  return (
    <Link
      href={trail.href}
      className="inline-flex min-h-11 max-w-full items-center gap-2 self-start border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <ArrowLeft aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 break-words">
        {t("backTo", { name: trail.name, tab: t(`tabs.${trail.tab}`) })}
      </span>
    </Link>
  );
}
