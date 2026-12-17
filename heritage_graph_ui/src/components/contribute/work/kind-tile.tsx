import { HgIcon } from "@/components/hg-icon";
import { KIND_ICON } from "@/lib/contribution-stage";
import type { ContributionKind } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

interface KindTileProps {
  kind: ContributionKind;
  size?: "md" | "lg";
  className?: string;
}

/** A square tile carrying the icon of a contribution's kind. Decorative. */
export function KindTile({ kind, size = "md", className }: KindTileProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground",
        size === "lg" ? "size-14" : "size-11",
        className,
      )}
    >
      <HgIcon name={KIND_ICON[kind]} className={size === "lg" ? "size-7" : "size-5"} />
    </span>
  );
}
