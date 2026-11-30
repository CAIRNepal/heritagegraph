import Image from "next/image";
import Link from "next/link";
import { APP_URL, CATEGORIES, exploreHref } from "@/lib/config";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MobileMenu } from "@/components/MobileMenu";

export function Navbar() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-5 md:px-8">
        <Link href="/" className="flex items-center gap-2" aria-label="HeritageGraph home">
          <Image src="/logo.svg" alt="" width={32} height={32} priority />
          <span className="font-serif text-xl tracking-tight">HeritageGraph</span>
        </Link>
        <nav aria-label="Categories" className="hidden items-center gap-5 lg:flex">
          {CATEGORIES.map((c) => (
            <Link
              key={c.slug}
              href={exploreHref(c.slug)}
              className="text-sm text-muted-foreground hover:text-accent"
            >
              {c.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <ThemeToggle />
          <a
            href={APP_URL}
            className="label-caps hidden bg-foreground px-5 py-2.5 text-background hover:bg-primary-container hover:text-primary-foreground sm:inline-block"
          >
            Curator access
          </a>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
