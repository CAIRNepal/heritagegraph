import type { Significance } from "@/lib/heritage-record";

interface RecognitionStripProps {
  items: Significance[];
}

export function RecognitionStrip({ items }: RecognitionStripProps) {
  return (
    <ul className="flex flex-wrap gap-3">
      {items.map((s) => (
        <li key={s.label} className="border bg-surface-low px-4 py-3">
          <p className="font-serif text-lg">{s.label}</p>
          <p className="text-xs text-muted-foreground">
            {[s.authority, s.year].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </ul>
  );
}
