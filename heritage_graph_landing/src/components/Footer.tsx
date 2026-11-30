import Image from "next/image";
import Link from "next/link";
import { APP_URL, CATEGORIES, exploreHref } from "@/lib/config";

export function Footer() {
  return (
    <footer className="border-t bg-surface-low">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 md:grid-cols-3 md:px-8">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Image src="/logo.svg" alt="" width={28} height={28} />
            <span className="font-serif text-lg">HeritageGraph</span>
          </div>
          <p className="max-w-xs text-sm text-muted-foreground">
            Nepal&apos;s cultural heritage as open linked data. A CAIR-Nepal project.
          </p>
        </div>
        <nav aria-label="Explore" className="flex flex-col gap-2">
          <span className="label-caps text-secondary">Explore</span>
          {CATEGORIES.map((c) => (
            <Link key={c.slug} href={exploreHref(c.slug)} className="text-sm hover:text-accent">
              {c.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Project" className="flex flex-col gap-2">
          <span className="label-caps text-secondary">Project</span>
          <Link href="/api" className="text-sm hover:text-accent">
            API
          </Link>
          <a href={APP_URL} className="text-sm hover:text-accent">
            Curator access
          </a>
        </nav>
      </div>
    </footer>
  );
}
