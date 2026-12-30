import Link from "next/link";

import { LayoutText } from "@/components/LayoutText";
import { Poster } from "@/components/imdb/Poster";
import type { ConnectedPerson } from "@/lib/heritage-record";
import { CATEGORY_LABEL } from "@/lib/page-layout";

interface PeopleSectionProps {
  people: ConnectedPerson[];
}

export function PeopleSection({ people }: PeopleSectionProps) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {people.map((c) => {
        const body = (
          <>
            <Poster name={c.name} category={c.category} className="size-16 shrink-0 [border-radius:9999px]" />
            <span className="min-w-0">
              <span className="block font-serif text-lg leading-5 [overflow-wrap:anywhere] group-hover:underline">
                {c.name}
              </span>
              <span className="block text-sm text-muted-foreground">
                {c.role}
                {c.dates ? ` · ${c.dates}` : ""}
              </span>
              <span className="label-caps text-outline"><LayoutText text={CATEGORY_LABEL[c.category]} /></span>
            </span>
          </>
        );
        return (
          <li key={c.name} className="min-w-0">
            {c.slug ? (
              <Link href={`/heritage/${c.slug}`} className="group flex items-center gap-4">
                {body}
              </Link>
            ) : (
              <div className="group flex items-center gap-4">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
