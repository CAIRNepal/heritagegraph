import type { MediaItem } from "@/lib/heritage-record";
import { cn } from "@/lib/utils";

interface PosterProps {
  name: string;
  /** A real image, when the record has one. Without it a neutral tile with initials is shown. */
  image?: MediaItem;
  /** Which rendition to load: cards use "thumb", heroes and lightboxes "medium" or "full". */
  size?: "thumb" | "medium" | "full";
  alt?: string;
  className?: string;
  /** Above-the-fold images load eagerly; everything else is lazy. */
  priority?: boolean;
  /** "contain" shows the whole image (lightbox); "cover" fills the tile. */
  fit?: "cover" | "contain";
}

function source(image: MediaItem, size: NonNullable<PosterProps["size"]>): string | undefined {
  if (size === "full") return image.src ?? image.mediumSrc ?? image.thumbSrc;
  if (size === "medium") return image.mediumSrc ?? image.thumbSrc ?? image.src;
  return image.thumbSrc ?? image.mediumSrc ?? image.src;
}

/** An image tile. Falls back to initials on a plain tile when there is no image. */
export function Poster({ name, image, size = "thumb", alt, className, priority, fit = "cover" }: PosterProps) {
  const url = image ? source(image, size) : undefined;
  if (image && url) {
    return (
      <div className={cn("relative overflow-hidden bg-surface-high", className)}>
        {/* Wikimedia serves pre-sized thumbnails, so the Next image optimiser would only add a hop. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt ?? image.alt}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          className={cn("absolute inset-0 size-full", fit === "contain" ? "object-contain" : "object-cover")}
        />
      </div>
    );
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("");
  return (
    <div
      role="img"
      aria-label={alt ?? name}
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-surface-high text-muted-foreground",
        className,
      )}
    >
      <span aria-hidden className="font-serif text-4xl opacity-70">
        {initials}
      </span>
    </div>
  );
}
