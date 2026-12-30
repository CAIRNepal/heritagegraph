import {
  AlignLeft,
  BookOpen,
  CalendarDays,
  CircleCheck,
  Hash,
  Info,
  Landmark,
  Languages,
  Layers,
  MapPin,
  PenLine,
  Quote,
  Ruler,
  Shapes,
  Tag,
  type LucideIcon,
} from "lucide-react";

import type { ItemFact, ItemKey } from "@/lib/record-kinds";

const ICON: Partial<Record<ItemKey, LucideIcon>> = {
  type: Shapes,
  date: CalendarDays,
  dateText: Quote,
  script: PenLine,
  language: Languages,
  material: Layers,
  technique: PenLine,
  extent: AlignLeft,
  dimensions: Ruler,
  subject: BookOpen,
  author: PenLine,
  completeness: CircleCheck,
  publisher: Landmark,
  identifier: Hash,
  keeper: Landmark,
  reference: Hash,
  location: MapPin,
  access: Info,
};

/** The catalogue entry at a glance: one cell per fact the record states, none for those it does not. */
export function QuickFacts({ facts }: { facts: ItemFact[] }) {
  return (
    // Hairlines come from a 1px gap over a rule-coloured ground; a lone last cell takes the row.
    <dl className="grid gap-px border bg-border sm:grid-cols-2 sm:[&>div:last-child:nth-child(odd)]:col-span-2">
      {facts.map((f) => {
        const Icon = ICON[f.key] ?? Tag;
        return (
          <div key={f.label} className="flex min-w-0 gap-3 bg-background p-4">
            <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0">
              <dt className="label-caps text-muted-foreground">{f.label}</dt>
              <dd className="mt-1 font-serif text-lg leading-snug [overflow-wrap:anywhere]">{f.value}</dd>
            </div>
          </div>
        );
      })}
    </dl>
  );
}
