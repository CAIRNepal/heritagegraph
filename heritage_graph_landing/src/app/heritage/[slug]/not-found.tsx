import Link from "next/link";
import { T } from "@/components/T";
import { exploreHref } from "@/lib/config";

export const metadata = { title: "Record not found | HeritageGraph", robots: { index: false } };

export default function RecordNotFound() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-24 md:px-8">
      <span className="label-caps text-muted-foreground">404</span>
      <h1 className="mt-3 text-display"><T k="chrome.notFound.recordHeading" /></h1>
      <p className="mt-6 font-serif text-xl text-muted-foreground">
        <T k="chrome.notFound.recordBody" />
      </p>
      <Link href={exploreHref()} className="mt-8 inline-block border px-4 py-2 text-sm hover:bg-surface-low">
        <T k="chrome.notFound.search" />
      </Link>
    </section>
  );
}
