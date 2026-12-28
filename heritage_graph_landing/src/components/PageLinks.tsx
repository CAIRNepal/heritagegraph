import Link from "next/link";
import { Labelled } from "@/app/explore/explore-labels";
import { T } from "@/components/T";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { pageWindow } from "@/lib/page-window";
import { cn } from "@/lib/utils";

interface PageLinksProps {
  page: number;
  pages: number;
  href: (page: number) => string;
  /** Arrows and "Page 3 of 25" only, for a toolbar above the list. */
  compact?: boolean;
}

const cell =
  "inline-flex h-11 min-w-11 items-center justify-center gap-2 px-3 text-sm tabular-nums focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground";

/** Page numbers as plain links, so they work without JavaScript. Matches the signed-in app's pager. */
export function PageLinks({ page, pages, href, compact = false }: PageLinksProps) {
  if (pages <= 1) return null;
  const step = (label: "previous" | "next", target: number, rel: "prev" | "next") => {
    const text = (
      <span className={compact ? "sr-only" : undefined}>
        <T k={`explore.pagination.${label}`} />
      </span>
    );
    const body = (
      <>
        {rel === "prev" && <ArrowLeft className="size-4" aria-hidden />}
        {text}
        {rel === "next" && <ArrowRight className="size-4" aria-hidden />}
      </>
    );
    return (
      <li>
        {target >= 1 && target <= pages ? (
          <Link href={href(target)} rel={rel} className={cn(cell, "label-caps hover:bg-surface-high")}>
            {body}
          </Link>
        ) : (
          <span aria-hidden className={cn(cell, "label-caps text-muted-foreground opacity-50")}>
            {body}
          </span>
        )}
      </li>
    );
  };
  return (
    <Labelled as="nav" labelKey={compact ? "explore.pagination.topLabel" : "explore.nav.pagination"}>
      <ul className="flex w-fit divide-x border bg-background">
        {step("previous", page - 1, "prev")}
        {!compact &&
          pageWindow(page, pages).map((slot, i) =>
            slot === "gap" ? (
              <li key={`gap-${i}`} aria-hidden className={cn(cell, "hidden text-muted-foreground md:inline-flex")}>
                …
              </li>
            ) : (
              <li key={slot} className="hidden md:block">
                <Link
                  href={href(slot)}
                  aria-current={slot === page ? "page" : undefined}
                  className={cn(
                    cell,
                    slot === page ? "bg-primary-fill font-medium text-primary-fill-foreground" : "hover:bg-surface-high",
                  )}
                >
                  <span className="sr-only">
                    <T k="explore.pagination.goTo" values={{ page: slot }} />
                  </span>
                  <span aria-hidden>{slot}</span>
                </Link>
              </li>
            ),
          )}
        <li className={cn(cell, "whitespace-nowrap", !compact && "md:hidden")}>
          <T k="explore.pagination.page" values={{ page, total: pages }} />
        </li>
        {step("next", page + 1, "next")}
      </ul>
    </Labelled>
  );
}
