"use client";

import Link from "next/link";

import { BrandLockup } from "@/components/BrandLockup";
import { RecentlyViewed } from "@/components/footer/RecentlyViewed";
import { LicenceLink } from "@/components/imdb/LicenceLink";
import { APP_URL } from "@/lib/config";
import { footerColumns } from "@/lib/footer-links";
import { usePageLicence } from "@/lib/page-licence";
import { useOfferedCategories } from "@/lib/use-offered-categories";
import { useT } from "@/lib/use-t";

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
  const t = useT("chrome");
  const licence = usePageLicence();
  const year = new Date().getFullYear();
  const all = footerColumns(useOfferedCategories());
  const columns = all.filter((c) => c.title !== LEGAL_TITLE);
  const legal = all.find((c) => c.title === LEGAL_TITLE)?.links ?? [];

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
              {t("footer.join.title")}
            </h2>
            <p className="mt-2 max-w-md text-pretty text-sm text-muted-foreground">
              {t("footer.join.body")}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href={`${APP_URL}/contribute`}
              className="label-caps inline-flex h-11 items-center bg-primary-fill px-5 text-primary-fill-foreground hover:bg-primary-container"
            >
              {t("footer.join.contribute")}
            </a>
            <a
              href={`${APP_URL}/auth/login`}
              className="label-caps inline-flex h-11 items-center border px-5 hover:border-foreground"
            >
              {t("footer.join.createAccount")}
            </a>
          </div>
        </section>

        <div className="grid gap-x-10 gap-y-10 py-12 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
          <div className="max-w-sm sm:col-span-2 lg:col-span-1">
            <Link href="/" aria-label={t("header.homeAria")} className="inline-flex items-center gap-3">
              <BrandLockup tagline={t("footer.tagline")} />
            </Link>
            <p className="mt-4 text-pretty text-sm leading-relaxed text-muted-foreground">
              {t("footer.description")}
            </p>
            <p className="mt-5 text-sm text-muted-foreground">
              {t("footer.projectOf")}{" "}
              <a
                href="https://www.cair-nepal.org/"
                className="font-medium text-foreground underline decoration-outline underline-offset-4 hover:decoration-foreground"
              >
                CAIR-Nepal
              </a>
            </p>
          </div>

          {columns.map((col) => (
            <nav key={col.title} aria-label={t(col.titleKey)}>
              <h2 className="label-caps text-foreground">{t(col.titleKey)}</h2>
              <ul className="mt-4 flex flex-col gap-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <FooterLinkItem href={l.href} label={t(l.labelKey)} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="flex flex-col gap-4 border-t py-6 md:flex-row md:items-center md:justify-between">
          <p className="max-w-2xl text-xs text-muted-foreground">
            {licence ? (
              <>
                {t("footer.copyrightBefore", { year })} <LicenceLink licence={licence} />; {t("footer.copyrightAfter")}
              </>
            ) : (
              t("footer.copyright", { year })
            )}
          </p>
          {legal.length > 0 && (
            <nav aria-label={t("footer.groups.legal")} className="flex items-center gap-5">
              {legal.map((l) => (
                <FooterLinkItem key={l.label} href={l.href} label={t(l.labelKey)} className="text-xs" />
              ))}
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}
