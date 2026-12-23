'use client';

/**
 * Chrome shared by the public shell and the workspace shell.
 *
 * Both shells render the same bar and the same footer, from here, so moving
 * between them changes the page and nothing else. When these lived inline in
 * the workspace layout, the public entry page could only match them by
 * duplication — and duplicated chrome drifts.
 */

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { Github, Mail } from 'lucide-react';

import { IconPencilPlus } from '@tabler/icons-react';

import AuthButtons from '@/components/AuthButtons';
import { BrandLockup } from '@/components/brand-lockup';
import { BrandMark } from '@/components/brand-mark';
import { CommandMenuTrigger } from '@/components/command-menu';
import { LanguageToggle } from '@/components/language-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { useHeroSearchInView } from '@/hooks/use-hero-search-in-view';
import { navCta } from '@/lib/nav-cta';
import { archivalPrimaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

const NotificationBell = dynamic(
  () => import('@/components/notification-bell').then((mod) => mod.NotificationBell),
  { ssr: false },
);

/**
 * Everything right of the brand: the search field, then the utilities, then
 * the one filled button — the landing bar's order, with notifications in the
 * place the landing gives "Saved".
 *
 * Breakpoints key to `@container/header`, the bar's own width, so the bar
 * behaves the same in both shells. The progress badge that used to sit here
 * is in the dashboard and the account menu; it was the fourth control saying
 * "you are signed in".
 */
export function HeaderControls() {
  const { status } = useSession();
  const authed = status === 'authenticated';
  // The entry page has its own search; the bar's steps aside while that one is on screen.
  // The space is kept, so nothing shifts. ⌘K still opens the palette from anywhere.
  const heroInView = useHeroSearchInView();
  const stepAside = cn(
    'transition-opacity duration-200 motion-reduce:transition-none',
    heroInView && 'pointer-events-none opacity-0',
  );
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 @[48rem]/header:gap-4">
      <div
        inert={heroInView}
        aria-hidden={heroInView || undefined}
        className={cn(
          'hidden min-w-0 flex-1 @[60rem]/header:flex @[60rem]/header:max-w-xl',
          stepAside,
        )}
      >
        <CommandMenuTrigger />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <div inert={heroInView} aria-hidden={heroInView || undefined} className={cn('@[60rem]/header:hidden', stepAside)}>
          <CommandMenuTrigger variant="icon" />
        </div>
        {authed ? <NotificationBell /> : null}
        {/* English and Turkish (ADR 0003). Below lg the switch lives in the menu. */}
        <LanguageToggle className="hidden lg:inline-flex" />
        <ThemeToggle />
        <SiteCta />
        {authed ? <AuthButtons /> : null}
      </div>
    </div>
  );
}

/**
 * The filled button that closes the bar, in the slot of the landing site's
 * "Curator access". Signed out it starts Google sign-in; signed in it is
 * Contribute, the app's own next step (see lib/nav-cta). The account menu
 * beside it holds the dashboard and sign-out.
 */
export function SiteCta() {
  const { status } = useSession();
  const t = useTranslations('nav');
  const cta = navCta(status);
  const cls = cn('h-11 shrink-0 rounded-none px-4', archivalPrimaryButton);

  if (cta.action === 'pending') {
    // Fixed width so the bar does not shift when the session resolves.
    return <div aria-hidden="true" className="h-11 w-24 shrink-0" />;
  }
  if (cta.action === 'contribute') {
    // On a phone the account menu and the menu drawer both hold Contribute;
    // the bar keeps its room for the brand.
    return (
      <Button asChild className={cn(cls, 'hidden gap-2 @[40rem]/header:inline-flex')}>
        <Link href={cta.href}>
          <IconPencilPlus className="size-4" aria-hidden="true" />
          {t(cta.labelKey)}
        </Link>
      </Button>
    );
  }
  return (
    <Button className={cls} onClick={() => signIn('google')}>
      {t(cta.labelKey)}
    </Button>
  );
}

/** Footer link columns. Every destination is a route that exists in this app. */
const FOOTER_COLUMNS = [
  {
    key: 'explore',
    links: [
      { label: ['nav', 'heritageMuseum'], href: '/heritage-museum' },
      { label: ['nav', 'stories'], href: '/stories', experimental: true },
      { label: ['siteFooter', 'atlas'], href: '/atlas' },
    ],
  },
  {
    key: 'contribute',
    links: [
      { label: ['nav', 'contribute'], href: '/contribute' },
      { label: ['nav', 'mySubmissions'], href: '/contribute/my-contributions' },
      { label: ['nav', 'dashboard'], href: '/dashboard' },
      { label: ['nav', 'contributors'], href: '/community/contributors' },
    ],
  },
  {
    key: 'about',
    links: [
      { label: ['nav', 'about'], href: '/about' },
      { label: ['nav', 'methods'], href: '/methods' },
      { label: ['nav', 'team'], href: '/team' },
      { label: ['nav', 'organizations'], href: '/community/organizations' },
    ],
  },
] as const;

const LEGAL_LINKS = [
  { key: 'privacy', href: '/privacy' },
  { key: 'terms', href: '/terms' },
  { key: 'services', href: '/services' },
] as const;

const footerLinkCls =
  'text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const iconLinkCls =
  'inline-flex size-10 items-center justify-center border border-border text-muted-foreground transition-colors hover:border-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function FooterIconLinks() {
  const t = useTranslations('siteFooter');
  return (
    <div className="flex items-center gap-2">
      <a
        href="https://github.com/CAIRNepal/heritagegraph"
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('github')}
        className={iconLinkCls}
      >
        <Github className="size-4" aria-hidden="true" />
      </a>
      <a href="mailto:info@cair-nepal.org" aria-label={t('email')} className={iconLinkCls}>
        <Mail className="size-4" aria-hidden="true" />
      </a>
    </div>
  );
}

/**
 * The site footer. `full` (the public pages) carries the brand, the three link
 * columns and the legal row; `compact` (the workspace, which already has a
 * sidebar of its own) is one quiet row so it never competes with the work.
 */
export function SiteFooter({ variant = 'full' }: { variant?: 'full' | 'compact' }) {
  const t = useTranslations('siteFooter');
  const tNav = useTranslations('nav');
  const year = new Date().getFullYear();
  const label = ([ns, key]: readonly [string, string]) =>
    ns === 'nav' ? tNav(key) : t(key);

  if (variant === 'compact') {
    return (
      <footer className="border-t border-border bg-background px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex items-center gap-2.5">
            <BrandMark compact className="h-6 w-auto" />
            <p className="text-xs text-muted-foreground">{t('licence', { year })}</p>
          </div>
          <nav aria-label={t('legal')} className="flex items-center gap-4">
            {LEGAL_LINKS.map(({ key, href }) => (
              <Link key={key} href={href} className="text-xs text-muted-foreground hover:text-foreground hover:underline underline-offset-4">
                {t(key)}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-border bg-muted/40">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid gap-x-10 gap-y-10 py-12 md:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="max-w-sm">
            <Link
              href="/"
              aria-label={tNav('home')}
              className="inline-flex items-center gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <BrandLockup tagline={t('brandTagline')} />
            </Link>
            <p className="mt-4 text-pretty text-sm leading-relaxed text-muted-foreground">
              {t('tagline')}
            </p>
            <p className="mt-5 text-sm text-muted-foreground">
              {t('projectOf')}{' '}
              <a
                href="https://www.cair-nepal.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
              >
                CAIR-Nepal
              </a>
            </p>
          </div>

          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.key} aria-labelledby={`footer-${col.key}`}>
              <h2 id={`footer-${col.key}`} className="label-caps text-foreground">
                {t(col.key)}
              </h2>
              <ul className="mt-4 flex flex-col gap-3">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className={footerLinkCls}>
                      {label(l.label)}
                      {'experimental' in l && l.experimental ? (
                        <span className="label-caps ml-2 border border-border px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
                          {tNav('experimental')}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="flex flex-col gap-4 border-t border-border py-6 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-muted-foreground">{t('licence', { year })}</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <nav aria-label={t('legal')} className="flex items-center gap-5">
              {LEGAL_LINKS.map(({ key, href }) => (
                <Link key={key} href={href} className={cn(footerLinkCls, 'text-xs')}>
                  {t(key)}
                </Link>
              ))}
            </nav>
            <FooterIconLinks />
          </div>
        </div>
      </div>
    </footer>
  );
}

/**
 * The bar itself, so both shells share one set of paddings and borders: a flat
 * surface with a 1px hairline beneath it (DESIGN.md: no shadow, no blur), 4rem
 * tall in both, as on the landing site.
 */
export function SiteBar({
  children,
  landing = false,
}: {
  children: React.ReactNode;
  /** The public pages: the row is centred at the landing's max width. The workspace runs full width, over its sidebar. */
  landing?: boolean;
}) {
  return (
    <header
      className="@container/header sticky top-0 z-40 h-16 border-b border-border bg-background"
      role="banner"
    >
      <div
        className={cn(
          'relative flex h-full items-center gap-3 @[48rem]/header:gap-4',
          landing ? 'mx-auto max-w-7xl px-4 md:px-8' : 'px-4 md:px-6',
        )}
      >
        {children}
      </div>
    </header>
  );
}
