import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Poster } from "@/components/imdb/Poster";
import type { HeritageRecord } from "@/lib/heritage-record";
import { CATEGORY_LABEL } from "@/lib/page-layout";
import { recordSource } from "@/lib/record-source-instance";

interface RailProps {
  title: string;
  subtitle?: string;
  items: HeritageRecord[];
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
        {items.map((r) => (
          <li key={r.slug} className="w-40 shrink-0 snap-start border bg-surface-low md:w-48">
            <Link href={`/heritage/${r.slug}`} className="group block">
              <Poster name={r.name} caption={r.media[0]?.alt} className="aspect-[2/3] w-full" />
              <div className="space-y-1 p-3">
                <p className="line-clamp-2 font-serif text-base leading-5 group-hover:text-accent">{r.name}</p>
                <p lang="ne" className="text-xs text-muted-foreground">
                  {r.nameNe}
                </p>
                <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[r.category]}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface FeaturedHeroProps {
  record: HeritageRecord;
  upNext: HeritageRecord[];
}

function FeaturedHero({ record, upNext }: FeaturedHeroProps) {
  return (
    <section className="bg-tertiary text-primary-foreground">
      <div className="mx-auto grid max-w-7xl gap-6 px-5 py-8 md:grid-cols-[1fr_320px] md:px-8">
        <Link href={`/heritage/${record.slug}`} className="group relative block overflow-hidden">
          <Poster name={record.name} className="aspect-video w-full" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-scrim/80 to-transparent p-5 text-on-scrim">
            <span className="label-caps">Featured · {CATEGORY_LABEL[record.category]}</span>
            <h2 className="mt-1 text-3xl group-hover:underline md:text-4xl">{record.name}</h2>
            <p className="mt-1 max-w-xl text-sm opacity-80">{record.tagline}</p>
          </div>
        </Link>
        <aside aria-label="Up next">
          <h2 className="label-caps mb-3 text-accent">Up next</h2>
          <ul className="space-y-3">
            {upNext.map((r) => (
              <li key={r.slug}>
                <Link href={`/heritage/${r.slug}`} className="group flex gap-3">
                  <Poster name={r.name} className="h-24 w-16 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-serif text-lg leading-5 group-hover:underline">{r.name}</span>
                    <span className="line-clamp-2 text-xs opacity-70">{r.summary}</span>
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

/** Home: featured banner then rails, ordered editorially by the record source. */
export async function HomeRails() {
  const [all, festivals, monuments] = await Promise.all([
    recordSource.list(),
    recordSource.list({ category: "festivals" }),
    recordSource.list({ category: "monuments" }),
  ]);
  const [featured, ...rest] = all;
  if (!featured) return null;
  return (
    <>
      <FeaturedHero record={featured} upNext={rest.slice(0, 3)} />
      <div className="pt-10">
        <Rail title="Featured heritage" subtitle="Chosen by our editors" items={all.slice(0, 8)} />
        <Rail title="Festivals" subtitle="Calendar highlights" items={festivals} href="/explore?category=festivals" />
        <Rail title="Monuments" subtitle="Temples, stupas and squares" items={monuments} href="/explore?category=monuments" />
      </div>
    </>
  );
}
