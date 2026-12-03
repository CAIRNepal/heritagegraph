interface SectionFrameProps {
  id: string;
  title: string;
  aside?: string;
  children: React.ReactNode;
}

export function SectionFrame({ id, title, aside, children }: SectionFrameProps) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 space-y-4">
      <div className="flex items-baseline gap-3 border-l-4 border-accent pl-3">
        <h2 id={`${id}-h`} className="text-2xl">
          {title}
        </h2>
        {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}
