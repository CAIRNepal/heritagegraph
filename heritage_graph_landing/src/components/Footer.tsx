import Link from "next/link";

import { BrandMark } from "@/components/BrandMark";
import { Wordmark } from "@/components/Wordmark";
import { RecentlyViewed } from "@/components/footer/RecentlyViewed";
import { APP_URL } from "@/lib/config";
import { FOOTER_COLUMNS } from "@/lib/footer-links";

interface FooterLinkItemProps {
  href: string;
  label: string;
  className?: string;
}

function FooterLinkItem({ href, label, className = "text-sm" }: FooterLinkItemProps) {
  const cls = `${className} text-muted-foreground underline-offset-4 hover:text-foreground hover:underline`;
  return href.startsWith("/") ? (
    <Link href={href} className={cls}>
      {label}
    </Link>
  ) : (
    <a href={href} className={cls}>
      {label}
    </a>
  );
}

/** Legal links sit in the bottom row; every other column joins the link grid beside the brand. */
const LEGAL_TITLE = "Legal";

export function Footer() {
  const columns = FOOTER_COLUMNS.filter((c) => c.title !== LEGAL_TITLE);
  const legal = FOOTER_COLUMNS.find((c) => c.title === LEGAL_TITLE)?.links ?? [];

  return (
    <footer className="border-t bg-surface-low">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <RecentlyViewed />

        <section
          aria-labelledby="join-title"
          className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-b py-10"
        >
          <div>
            <h2 id="join-title" className="font-serif text-2xl md:text-3xl">
              Help build the record
            </h2>
            <p className="mt-2 max-w-md text-pretty text-sm text-muted-foreground">
              HeritageGraph is open data, built by its contributors. Add what you know, with a source.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href={`${APP_URL}/contribute`}
              className="label-caps inline-flex h-11 items-center bg-primary-fill px-5 text-primary-fill-foreground hover:bg-primary-container"
            >
              Contribute
            </a>
            <a
              href={`${APP_URL}/auth/login`}
              className="label-caps inline-flex h-11 items-center border px-5 hover:border-foreground"
            >
              Create an account
            </a>
          </div>
        </section>

        <div className="grid gap-x-10 gap-y-10 py-12 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
          <div className="max-w-sm sm:col-span-2 lg:col-span-1">
            <Link href="/" aria-label="HeritageGraph home" className="inline-flex items-center gap-3">
              <BrandMark className="h-12 w-auto" />
              <Wordmark className="text-3xl" />
            </Link>
            <p className="mt-4 text-pretty text-sm leading-relaxed text-muted-foreground">
              An open, sourced record of Nepal&rsquo;s cultural heritage: its places, people, festivals and
              traditions.
            </p>
            <p className="mt-5 text-sm text-muted-foreground">
              A project of{" "}
              <a
                href="https://www.cair-nepal.org/"
                className="font-medium text-foreground underline decoration-outline underline-offset-4 hover:decoration-foreground"
              >
                CAIR-Nepal
              </a>
            </p>
          </div>

          {columns.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="label-caps text-foreground">{col.title}</h2>
              <ul className="mt-4 flex flex-col gap-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <FooterLinkItem href={l.href} label={l.label} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="flex flex-col gap-4 border-t py-6 md:flex-row md:items-center md:justify-between">
          <p className="max-w-2xl text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} CAIR-Nepal. Record data is open under CC BY 4.0; images carry the
            licence shown with each one. Nepali names appear where available.
          </p>
          {legal.length > 0 && (
            <nav aria-label={LEGAL_TITLE} className="flex items-center gap-5">
              {legal.map((l) => (
                <FooterLinkItem key={l.label} href={l.href} label={l.label} className="text-xs" />
              ))}
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}
