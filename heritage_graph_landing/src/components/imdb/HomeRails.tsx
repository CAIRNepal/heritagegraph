import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Poster } from "@/components/imdb/Poster";
import { TLabelled } from "@/components/landing/LocalizedBits";
import { T } from "@/components/T";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { CATEGORIES_IN_ORDER, offeredCategories, type RecordCard } from "@/lib/heritage-record";
import { dayNumber, imagesFirst, selectHomeRails, type HomeRail } from "@/lib/home-rails";
import { recordSource } from "@/lib/record-source-instance";

type RailProps = Omit<HomeRail, "key">;

function Rail({ titleKey, subtitleKey, items, href }: RailProps) {
  if (items.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-5 pb-10 md:px-8 md:pb-12">
      <Link href={href} className="group mb-4 flex items-center gap-3 border-l-4 border-accent pl-3">
        <h2 className="text-2xl group-hover:underline md:text-3xl">
          <T k={titleKey} />
        </h2>
        <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
        {subtitleKey && (
          <span className="hidden text-sm text-muted-foreground sm:inline">
            <T k={subtitleKey} />
          </span>
        )}
      </Link>
      <ul className="hg-iast flex snap-x gap-4 overflow-x-auto pb-3">
        {items.map((r) => (
          <li key={r.slug} className="w-36 shrink-0 snap-start border bg-surface-low sm:w-40 md:w-48">
            <Link href={`/heritage/${r.slug}`} className="group block">
              <Poster name={r.name} image={r.image} category={r.category} className="aspect-[3/4] w-full" />
              <div className="space-y-1 p-3">
                <p className="line-clamp-2 font-sans text-base leading-5 [overflow-wrap:anywhere] group-hover:underline">{r.name}</p>
                {r.nameNe && (
                  <p lang="ne" className="text-xs text-muted-foreground">
                    {r.nameNe}
                  </p>
                )}
                {r.nameLocal && (
                  <p lang={r.nameLocalLang} className="text-xs text-muted-foreground">
                    {r.nameLocal}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{r.type}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface FeaturedHeroProps {
  record: RecordCard;
  upNext: RecordCard[];
}

function FeaturedHero({ record, upNext }: FeaturedHeroProps) {
  return (
    <section className="bg-hero text-hero-foreground">
      <div className="mx-auto grid max-w-7xl gap-6 px-5 py-6 md:grid-cols-[1fr_320px] md:px-8 md:py-8">
        <div>
          <Link href={`/heritage/${record.slug}`} className="group block">
            <Poster name={record.name} image={record.image} category={record.category} size="medium" priority className="aspect-video w-full" />
            <h2 className="mt-3 text-3xl group-hover:underline md:text-4xl">{record.name}</h2>
            {record.type && <p className="mt-1 text-sm opacity-80">{record.type}</p>}
          </Link>
          {record.summary && <p className="mt-1 max-w-xl text-sm opacity-80">{record.summary}</p>}
          {record.image && (
            <p className="mt-2 text-xs opacity-70">
              {record.image.credit} · {record.image.licence}
            </p>
          )}
        </div>
        <TLabelled as="aside" labelKey="home.rails.upNext" className="hidden md:block">
          <h2 className="label-caps mb-3 opacity-80">
            <T k="home.rails.upNext" />
          </h2>
          <ul className="space-y-3">
            {upNext.map((r) => (
              <li key={r.slug}>
                <Link href={`/heritage/${r.slug}`} className="group flex gap-3">
                  <Poster name={r.name} image={r.image} category={r.category} className="h-24 w-16 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-serif text-lg leading-5 group-hover:underline">{r.name}</span>
                    <span className="line-clamp-2 text-xs opacity-70">{r.summary || r.type}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </TLabelled>
      </div>
    </section>
  );
}

/** A rail of photographs when a category has enough of them; only a category with almost none falls back to unillustrated records. */
async function railItems(category: (typeof CATEGORIES_IN_ORDER)[number]): Promise<RecordCard[]> {
  const withImage = await recordSource.list({ category, limit: 12, withImage: true });
  if (withImage.length >= 3) return withImage;
  return imagesFirst([...withImage, ...(await recordSource.list({ category, limit: 12 }))]);
}

/** Home: featured banner then one rail per category, all read from the catalog. */
export async function HomeRails() {
  let selection;
  try {
    // Later categories with nothing published are not asked for.
    const { counts } = await recordSource.browse({ pageSize: 1 });
    const categories = offeredCategories(counts);
    const lists = await Promise.all(categories.map((c) => railItems(c)));
    selection = selectHomeRails(Object.fromEntries(categories.map((c, i) => [c, lists[i]])), {
      seed: dayNumber(),
    });
  } catch (e) {
    if (!(e instanceof CatalogUnavailableError)) throw e;
    console.error("[home] catalog unavailable:", e.message);
    return (
      <section className="mx-auto max-w-3xl px-5 py-12 text-center md:px-8">
        <p className="font-serif text-xl">
          <T k="home.rails.unavailableTitle" />
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          <T k="home.rails.unavailableBody" />
        </p>
      </section>
    );
  }
  const { featured, upNext, rails } = selection;
  return (
    <>
      {featured && <FeaturedHero record={featured} upNext={upNext} />}
      <div className="pt-10 md:pt-12">
        {rails.map(({ key, ...rail }) => (
          <Rail key={key} {...rail} />
        ))}
      </div>
    </>
  );
}
