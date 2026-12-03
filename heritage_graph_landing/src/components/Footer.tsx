import Image from "next/image";
import Link from "next/link";

import { RecentlyViewed } from "@/components/footer/RecentlyViewed";
import { APP_URL } from "@/lib/config";
import { comingSoonHref, FOOTER_COLUMNS } from "@/lib/footer-links";

const SOCIALS = ["Facebook", "Instagram", "YouTube", "X"];
const PARTNERS = ["Partner one", "Partner two", "Partner three"];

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

        <section
          aria-labelledby="join-title"
          className="grid gap-6 border-b py-8 md:grid-cols-[2fr_1fr_1fr]"
        >
          <div>
            <h2 id="join-title" className="font-serif text-2xl">
              Join HeritageGraph
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Contribute records, or follow new additions by email. Newsletter signup is a
              placeholder until the mailing service is connected.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <a
                href={`${APP_URL}/auth/login`}
                className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
              >
                Create an account
              </a>
              <form
                aria-label="Newsletter signup (placeholder)"
                className="flex gap-2"
                action="/coming-soon"
              >
                <label htmlFor="footer-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="footer-email"
                  type="email"
                  name="email"
                  placeholder="you@example.com"
                  className="rounded-md border bg-background px-3 py-2 text-sm"
                />
                <input type="hidden" name="page" value="Newsletter" />
                <button type="submit" className="rounded-md border px-3 py-2 text-sm">
                  Subscribe
                </button>
              </form>
            </div>
          </div>

          <div className="rounded-lg border bg-background p-4">
            <h3 className="label-caps text-secondary">Follow us</h3>
            <ul className="mt-2 flex flex-col gap-1">
              {SOCIALS.map((s) => (
                <li key={s}>
                  <Link href={comingSoonHref(s)} className="text-sm hover:text-accent">
                    {s}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border bg-background p-4">
            <h3 className="label-caps text-secondary">Plan a visit and get the app</h3>
            <div className="mt-2 flex items-center gap-3">
              <div
                role="img"
                aria-label="QR code placeholder"
                className="flex size-16 shrink-0 items-center justify-center border border-dashed text-[10px] text-muted-foreground"
              >
                QR code
              </div>
              <div className="flex flex-col gap-1">
                <Link href={comingSoonHref("Plan a visit")} className="text-sm hover:text-accent">
                  Plan a visit
                </Link>
                <Link href={comingSoonHref("Mobile app")} className="text-sm hover:text-accent">
                  Get the app
                </Link>
              </div>
            </div>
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

        <div className="flex flex-col gap-4 border-t py-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Image src="/logo.svg" alt="" width={24} height={24} />
            <span className="font-serif">HeritageGraph</span>
          </div>
          <ul aria-label="Partners" className="flex gap-3 text-xs text-muted-foreground">
            {PARTNERS.map((p) => (
              <li key={p} className="rounded border border-dashed px-2 py-1">
                {p}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} CAIR-Nepal. Records shown in English, with Nepali
            names where available.
          </p>
        </div>
      </div>
    </footer>
  );
}
