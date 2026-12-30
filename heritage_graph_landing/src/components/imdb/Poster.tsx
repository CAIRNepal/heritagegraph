import { HgIcon } from "@/components/hg-icon";
import { PosterImage } from "@/components/imdb/PosterImage";
import { CATEGORY_ICON } from "@/lib/category-icons";
import type { HeritageCategory, MediaItem } from "@/lib/heritage-record";
import { cn } from "@/lib/utils";

interface PosterProps {
  name: string;
  /** A real image, when the record has one. Without it the tile shows the record's name. */
  image?: MediaItem;
  /** Picks the icon on the no-image tile; a generic heritage-site icon otherwise. */
  category?: HeritageCategory;
  /** What the no-image tile reads instead of the name, e.g. a reel number, and a line under it. */
  tile?: { heading: string; detail?: string };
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

/**
 * What stands in for a missing photograph: the category icon and the record's
 * name, sized to the tile through a container query. Below 6rem wide only the
 * icon is drawn, because every small thumbnail already has the name beside it.
 */
function NameTile({ name, category, detail }: { name: string; category?: HeritageCategory; detail?: string }) {
  return (
    // The outer box is the query container; container units (cqi) only resolve
    // against an ancestor, so padding and gap live on the inner box.
    <div data-slot="name-tile" className="@container absolute inset-0">
      <div className="flex size-full flex-col items-center justify-center gap-[6cqi] p-[8cqi] text-center">
        <HgIcon
          name={category ? CATEGORY_ICON[category] : "heritage-site"}
          size="1em"
          className="shrink-0 text-[clamp(1rem,22cqi,2.5rem)] text-muted-foreground"
        />
        <span
          data-slot="name-tile-name"
          className="hidden max-w-full font-serif font-semibold leading-tight text-foreground/85 [overflow-wrap:anywhere] [text-wrap:balance] @min-[6rem]:line-clamp-3 text-[clamp(0.8125rem,9cqi,1.75rem)]"
        >
          {name}
        </span>
        {detail && (
          <span className="hidden max-w-full text-sm text-muted-foreground [overflow-wrap:anywhere] [text-wrap:balance] @min-[12rem]:line-clamp-3">
            {detail}
          </span>
        )}
      </div>
    </div>
  );
}

/** An image tile. Shows the record's name on a plain tile when there is no image or it fails to load. */
export function Poster({ name, image, category, tile, size = "thumb", alt, className, priority, fit = "cover" }: PosterProps) {
  const url = image ? source(image, size) : undefined;
  const label = alt ?? name;
  if (image && url) {
    return (
      <div className={cn("relative overflow-hidden bg-surface-high", className)}>
        <PosterImage
          src={url}
          alt={alt ?? image.alt}
          eager={priority}
          fit={fit}
          fallback={
            <div role="img" aria-label={label} className="absolute inset-0">
              <NameTile name={name} category={category} />
            </div>
          }
        />
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={tile ? [label, tile.heading, tile.detail].filter(Boolean).join(", ") : label}
      className={cn("relative overflow-hidden bg-surface-high", className)}
    >
      <NameTile name={tile?.heading ?? name} category={category} detail={tile?.detail} />
    </div>
  );
}
