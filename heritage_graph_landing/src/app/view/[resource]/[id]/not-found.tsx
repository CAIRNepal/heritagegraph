import Link from "next/link";
import { exploreHref } from "@/lib/config";

export default function RecordNotFound() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-24 md:px-8">
      <span className="label-caps text-accent">404</span>
      <h1 className="mt-3 text-display">Record not found</h1>
      <p className="mt-6 font-serif text-xl text-muted-foreground">
        This record does not exist or has not been published.
      </p>
      <Link
        href={exploreHref()}
        className="mt-8 inline-block border px-4 py-2 text-sm hover:bg-surface-low"
      >
        Back to Explore
      </Link>
    </section>
  );
}
