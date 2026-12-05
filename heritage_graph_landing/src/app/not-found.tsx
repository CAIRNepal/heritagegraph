import Link from "next/link";
import { exploreHref } from "@/lib/config";

export const metadata = { title: "Page not found | HeritageGraph", robots: { index: false } };

export default function NotFound() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-24 md:px-8">
      <span className="label-caps text-muted-foreground">404</span>
      <h1 className="mt-3 text-display">Page not found</h1>
      <p className="mt-6 font-serif text-xl text-muted-foreground">
        We could not find that page. Try searching the collection instead.
      </p>
      <Link href={exploreHref()} className="mt-8 inline-block border px-4 py-2 text-sm hover:bg-surface-low">
        Search the collection
      </Link>
    </section>
  );
}
