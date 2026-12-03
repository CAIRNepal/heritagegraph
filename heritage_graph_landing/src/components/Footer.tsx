import Image from "next/image";
import Link from "next/link";

import { RecentlyViewed } from "@/components/footer/RecentlyViewed";
import { APP_URL } from "@/lib/config";
import { FOOTER_COLUMNS } from "@/lib/footer-links";

interface FooterLinkItemProps {
  href: string;
  label: string;
}

function FooterLinkItem({ href, label }: FooterLinkItemProps) {
  const className = "text-sm hover:text-accent";
  return href.startsWith("/") ? (
    <Link href={href} className={className}>
      {label}
    </Link>
  ) : (
    <a href={href} className={className}>
      {label}
    </a>
  );
}

export function Footer() {
  return (
    <footer className="border-t bg-surface-low">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <RecentlyViewed />

        <section aria-labelledby="join-title" className="flex flex-wrap items-center justify-between gap-4 border-b py-8">
          <div>
            <h2 id="join-title" className="font-serif text-2xl">
              Help build the record
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              HeritageGraph is open data, built by its contributors. Add what you know, with a source.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={`${APP_URL}/contribute`} className="bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary-container">
              Contribute
            </a>
            <a href={`${APP_URL}/auth/login`} className="border px-4 py-2 text-sm hover:bg-surface-high">
              Create an account
            </a>
          </div>
        </section>

        <div className="grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-5">
          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title} className="flex flex-col gap-2">
              <span className="label-caps text-secondary">{col.title}</span>
              {col.links.map((l) => (
                <FooterLinkItem key={l.label} href={l.href} label={l.label} />
              ))}
            </nav>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t py-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Image src="/logo.svg" alt="" width={24} height={24} />
            <span className="font-serif">HeritageGraph</span>
          </div>
          <p className="max-w-xl text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} CAIR-Nepal. Record data is open under CC BY 4.0; images carry the
            licence shown with each one. Nepali names appear where available.
          </p>
        </div>
      </div>
    </footer>
  );
}
