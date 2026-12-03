import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Poster } from "@/components/imdb/Poster";
import { RatingBadge } from "@/components/imdb/RatingBadge";
import {
  CATEGORY_LABEL,
  byCategory,
  listEntities,
  topRated,
  type HeritageEntity,
} from "@/data/heritage-dummy";

interface RailProps {
  title: string;
  subtitle?: string;
  items: HeritageEntity[];
  href?: string;
}

function Rail({ title, subtitle, items, href = "/explore" }: RailProps) {
  if (items.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-5 pb-12 md:px-8">
      <Link href={href} className="group mb-4 flex items-center gap-3 border-l-4 border-accent pl-3">
        <h2 className="text-2xl group-hover:text-accent md:text-3xl">{title}</h2>
        <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
        {subtitle && <span className="hidden text-sm text-muted-foreground sm:inline">{subtitle}</span>}
      </Link>
      <ul className="flex snap-x gap-4 overflow-x-auto pb-3">
        {items.map((e) => (
          <li key={e.slug} className="w-40 shrink-0 snap-start border bg-surface-low md:w-48">
            <Link href={`/heritage/${e.slug}`} className="group block">
              <Poster name={e.name} className="aspect-[2/3] w-full" />
              <div className="space-y-1 p-3">
                <RatingBadge rating={e.rating} />
                <p className="line-clamp-2 font-serif text-base leading-5 group-hover:text-accent">{e.name}</p>
                <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[e.category]}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FeaturedHero({ entity }: { entity: HeritageEntity }) {
  return (
    <section className="bg-tertiary text-primary-foreground">
      <div className="mx-auto grid max-w-7xl gap-6 px-5 py-8 md:grid-cols-[1fr_320px] md:px-8">
        <Link href={`/heritage/${entity.slug}`} className="group relative block overflow-hidden">
          <Poster name={entity.name} className="aspect-video w-full" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-5 text-white">
            <span className="label-caps">Featured · {CATEGORY_LABEL[entity.category]}</span>
            <h2 className="mt-1 text-3xl group-hover:underline md:text-4xl">{entity.name}</h2>
            <p className="mt-1 max-w-xl text-sm text-white/80">{entity.tagline}</p>
          </div>
        </Link>
        <aside aria-label="Up next">
          <h2 className="label-caps mb-3 text-accent">Up next</h2>
          <ul className="space-y-3">
            {topRated(4)
              .filter((e) => e.slug !== entity.slug)
              .slice(0, 3)
              .map((e) => (
                <li key={e.slug}>
                  <Link href={`/heritage/${e.slug}`} className="group flex gap-3">
                    <Poster name={e.name} className="h-24 w-16 shrink-0" />
                    <span className="min-w-0">
                      <RatingBadge rating={e.rating} />
                      <span className="mt-1 block font-serif text-lg leading-5 group-hover:underline">
                        {e.name}
                      </span>
                      <span className="line-clamp-2 text-xs text-white/70">{e.summary}</span>
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}

/** IMDb-style home: featured banner then horizontally scrolling rails. Dummy data for now. */
export function HomeRails() {
  const all = listEntities();
  const featured = topRated(1)[0];
  return (
    <>
      <FeaturedHero entity={featured} />
      <div className="pt-10">
        <Rail title="Top rated heritage" subtitle="Highest community confidence" items={topRated(8)} />
        <Rail title="Festivals" subtitle="Calendar highlights" items={byCategory("festivals")} href="/explore?category=festivals" />
        <Rail title="Monuments" subtitle="Temples, stupas and squares" items={byCategory("monuments")} href="/explore?category=monuments" />
        <Rail title="Explore more" items={[...all].reverse()} />
      </div>
    </>
  );
}
