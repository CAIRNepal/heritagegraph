"use client";

import Link from "next/link";
import { Bookmark } from "lucide-react";

import { useLocalStore } from "@/lib/use-local-store";
import { useT } from "@/lib/use-t";

/** Saved collection link with a count badge from the local store. */
export function SavedLink() {
  const t = useT("chrome");
  const { saved } = useLocalStore();
  const count = saved.length;
  return (
    <Link
      href="/saved"
      aria-label={count > 0 ? t("header.savedCount", { count }) : t("header.saved")}
      className="relative inline-flex h-11 items-center gap-2 px-2 text-sm hover:underline"
    >
      <Bookmark className="size-4" aria-hidden />
      <span className="hidden sm:inline" aria-hidden>
        {t("header.saved")}
      </span>
      {count > 0 && (
        <span className="min-w-5 bg-primary-fill px-1 text-center text-[11px] leading-5 text-primary-fill-foreground">
          {count}
        </span>
      )}
    </Link>
  );
}
