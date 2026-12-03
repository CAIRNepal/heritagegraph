"use client";

import Link from "next/link";
import { Bookmark } from "lucide-react";

import { useLocalStore } from "@/lib/use-local-store";

/** Saved collection link with a count badge from the local store. */
export function SavedLink() {
  const { saved } = useLocalStore();
  const count = saved.length;
  return (
    <Link
      href="/explore?saved=1"
      aria-label={count > 0 ? `${count} saved` : "Saved"}
      className="relative inline-flex h-9 items-center gap-2 px-2 text-sm hover:text-accent"
    >
      <Bookmark className="size-4" aria-hidden />
      <span className="hidden sm:inline" aria-hidden>
        Saved
      </span>
      {count > 0 && (
        <span className="min-w-5 bg-primary px-1 text-center text-[11px] leading-5 text-primary-foreground">
          {count}
        </span>
      )}
    </Link>
  );
}
