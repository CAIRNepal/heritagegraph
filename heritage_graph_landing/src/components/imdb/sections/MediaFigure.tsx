import { Poster } from "@/components/imdb/Poster";
import type { MediaItem } from "@/lib/heritage-record";
import { cn } from "@/lib/utils";

interface MediaFigureProps {
  item: MediaItem;
  name: string;
  className?: string;
  size?: "thumb" | "medium" | "full";
  fit?: "cover" | "contain";
  /** Hide the credit line when a parent already shows it. */
  hideCredit?: boolean;
}

/** An image with real alt text plus its credit and licence. */
export function MediaFigure({ item, name, className, size = "thumb", fit, hideCredit }: MediaFigureProps) {
  return (
    <figure>
      <Poster
        name={name}
        image={item}
        size={size}
        fit={fit}
        alt={item.alt}
        className={cn("aspect-video w-full", className)}
      />
      {!hideCredit && (
        <figcaption className="mt-1 text-xs text-muted-foreground">
          {item.credit} · {item.licence}
        </figcaption>
      )}
    </figure>
  );
}
