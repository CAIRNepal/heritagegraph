import Link from "next/link";
import { pageWindow } from "@/lib/page-window";
import { cn } from "@/lib/utils";

interface PageLinksProps {
  page: number;
  pages: number;
  href: (page: number) => string;
}

const cell =
  "inline-flex h-11 min-w-11 items-center justify-center px-3 text-sm tabular-nums focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground";

/** Page numbers as plain links, so they work without JavaScript. Matches the signed-in app's pager. */
export function PageLinks({ page, pages, href }: PageLinksProps) {
  if (pages <= 1) return null;
  const step = (label: string, target: number, rel: "prev" | "next") => (
    <li>
      {target >= 1 && target <= pages ? (
        <Link href={href(target)} rel={rel} className={cn(cell, "label-caps hover:bg-surface-high")}>
          {label}
        </Link>
      ) : (
        <span aria-hidden className={cn(cell, "label-caps text-muted-foreground opacity-50")}>
          {label}
        </span>
      )}
    </li>
  );
  return (
    <nav aria-label="Pagination">
      <ul className="flex w-fit divide-x border">
        {step("Previous", page - 1, "prev")}
        {pageWindow(page, pages).map((slot, i) =>
          slot === "gap" ? (
            <li key={`gap-${i}`} aria-hidden className={cn(cell, "hidden text-muted-foreground md:inline-flex")}>
              …
            </li>
          ) : (
            <li key={slot} className="hidden md:block">
              <Link
                href={href(slot)}
                aria-label={`Page ${slot}`}
                aria-current={slot === page ? "page" : undefined}
                className={cn(
                  cell,
                  slot === page ? "bg-primary-fill font-medium text-primary-fill-foreground" : "hover:bg-surface-high",
                )}
              >
                {slot}
              </Link>
            </li>
          ),
        )}
        <li className={cn(cell, "text-muted-foreground md:hidden")}>
          <span className="sr-only">Page </span>
          {page} / {pages}
        </li>
        {step("Next", page + 1, "next")}
      </ul>
    </nav>
  );
}
