import type { Icon } from "@tabler/icons-react";

import { cn } from "@/lib/utils";

interface FilterChipProps {
  icon: Icon;
  active: boolean;
  onClick: () => void;
  count?: number;
  children: React.ReactNode;
}

/** One choice in a row of filters above a list. */
export function FilterChip({ icon: ChipIcon, active, onClick, count, children }: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 items-center gap-2 border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active
          ? "border-primary-fill bg-primary-fill text-primary-fill-foreground"
          : "border-border bg-card text-foreground hover:border-foreground",
      )}
    >
      <ChipIcon aria-hidden className="size-4" />
      {children}
      {count !== undefined ? (
        <span className={cn("text-xs tabular-nums", active ? "opacity-85" : "text-muted-foreground")}>
          {count}
        </span>
      ) : null}
    </button>
  );
}
