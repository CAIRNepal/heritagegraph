"use client";

import { ExternalLink } from "lucide-react";

import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

interface HolderLinkProps {
  href: string;
  /** A text link, for where the button has already been shown on the page. */
  plain?: boolean;
  className?: string;
}

/**
 * The record this entry was made from, opened beside this one. The host is named
 * because the site it sits on is often not the institution that keeps the item.
 */
export function HolderLink({ href, plain, className }: HolderLinkProps) {
  const t = useT("record.item");
  const host = hostName(href);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "group inline-flex min-h-11 flex-col justify-center gap-0.5",
        plain
          ? "items-start self-start"
          : "items-center bg-primary-fill px-5 py-2 text-center text-primary-fill-foreground hover:bg-primary-container",
        className,
      )}
    >
      <span
        className={cn(
          "inline-flex items-center gap-2",
          plain ? "text-sm underline underline-offset-4" : "label-caps",
        )}
      >
        {t("view")}
        <ExternalLink className="size-4 shrink-0" aria-hidden />
      </span>
      {host && (
        <span className={cn("text-xs [overflow-wrap:anywhere]", plain ? "text-muted-foreground" : "opacity-85")}>
          {host}
        </span>
      )}
      <span className="sr-only">({t("newTab")})</span>
    </a>
  );
}

function hostName(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
