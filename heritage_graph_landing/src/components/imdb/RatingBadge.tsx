import { Star } from "lucide-react";

interface RatingBadgeProps {
  rating: number;
  count?: number;
}

export function RatingBadge({ rating, count }: RatingBadgeProps) {
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Star className="size-4 fill-accent text-accent" aria-hidden />
      <span className="font-semibold">{rating.toFixed(1)}</span>
      {count !== undefined && (
        <span className="text-xs text-muted-foreground">/10 · {count.toLocaleString()}</span>
      )}
    </span>
  );
}
