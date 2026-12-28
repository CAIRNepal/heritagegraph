import { cn } from "@/lib/utils";

interface SectionFrameProps {
  id: string;
  title: React.ReactNode;
  aside?: string;
  className?: string;
  children: React.ReactNode;
}

/** A record-page section: a serif heading over a hairline, then its content. */
export function SectionFrame({ id, title, aside, className, children }: SectionFrameProps) {
  return (
    <section
      id={id}
      data-hg-anchor={`record-${id}`}
      aria-labelledby={`${id}-h`}
      className={cn("scroll-mt-36 space-y-5", className)}
    >
      <div className="flex items-baseline justify-between gap-3 border-b pb-3">
        <h2 id={`${id}-h`} className="text-2xl md:text-3xl">
          {title}
        </h2>
        {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}
