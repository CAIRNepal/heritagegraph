import { PosterImage } from "@/components/imdb/PosterImage";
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

/** First letters of the first two words, by grapheme so Devanagari conjuncts and emoji are not split. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : undefined;
  return words
    .map((w) => (segmenter ? (segmenter.segment(w)[Symbol.iterator]().next().value?.segment ?? "") : Array.from(w)[0] ?? ""))
    .join("");
}

/** An image tile. Falls back to initials on a plain tile when there is no image or it fails to load. */
export function Poster({ name, image, size = "thumb", alt, className, priority, fit = "cover" }: PosterProps) {
  const url = image ? source(image, size) : undefined;
  const initialsTile = (
    <div
      role="img"
      aria-label={alt ?? name}
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-surface-high text-muted-foreground",
        className,
      )}
    >
      <span aria-hidden className="font-serif text-4xl opacity-70">
        {initialsOf(name)}
      </span>
    </div>
  );
  if (image && url) {
    return (
      <div className={cn("relative overflow-hidden bg-surface-high", className)}>
        <PosterImage
          src={url}
          alt={alt ?? image.alt}
          eager={priority}
          fit={fit}
          fallback={
            <div
              role="img"
              aria-label={alt ?? name}
              className="absolute inset-0 flex items-center justify-center text-muted-foreground"
            >
              <span aria-hidden className="font-serif text-4xl opacity-70">
                {initialsOf(name)}
              </span>
            </div>
          }
        />
      </div>
    );
  }
  return initialsTile;
}
