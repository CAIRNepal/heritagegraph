import { cn } from "@/lib/utils";

interface PosterProps {
  name: string;
  caption?: string;
  className?: string;
}

/** Placeholder artwork until real media is attached: token gradient plus initials. */
export function Poster({ name, caption, className }: PosterProps) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("");
  return (
    <div
      role="img"
      aria-label={caption ?? name}
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-primary-container to-tertiary text-primary-foreground",
        className,
      )}
    >
      <span className="font-serif text-4xl opacity-80">{initials}</span>
      {caption && (
        <span className="absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-[11px] leading-4 text-white">
          {caption}
        </span>
      )}
    </div>
  );
}
