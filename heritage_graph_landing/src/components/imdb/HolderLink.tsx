"use client";

import { ExternalLink } from "lucide-react";

import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

interface HolderLinkProps {
  href: string;
  className?: string;
}

/** The holder's own page for this item, opened beside this one. */
export function HolderLink({ href, className }: HolderLinkProps) {
  const t = useT("record.item");
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "label-caps inline-flex min-h-11 items-center justify-center gap-2 bg-primary-fill px-5 py-2 text-center text-primary-fill-foreground hover:bg-primary-container",
        className,
      )}
    >
      {t("view")}
      <ExternalLink className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">({t("newTab")})</span>
    </a>
  );
}
