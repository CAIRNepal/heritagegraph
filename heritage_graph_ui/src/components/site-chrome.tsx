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
import Image from 'next/image';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { Github, Mail, ExternalLink } from 'lucide-react';

import AuthButtons from '@/components/AuthButtons';
import { CommandMenuTrigger } from '@/components/command-menu';
import { LanguageSwitcher } from '@/components/language-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { UserProgressBadge } from '@/components/progression-widgets';
import { Button } from '@/components/ui/button';
import { navCta } from '@/lib/nav-cta';
import { archivalPrimaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

const NotificationBell = dynamic(
  () => import('@/components/notification-bell').then((mod) => mod.NotificationBell),
  { ssr: false },
);

/**
 * The controls at the right of the bar.
 *
 * Breakpoints are keyed to `@container/header` rather than the viewport: in the
 * workspace shell the bar sits inside a 288px sidebar inset, so at a 900px
 * viewport it is only 597px wide, and viewport-keyed breakpoints let controls
 * through that the bar has no room for. None of them can shrink.
 */
export function HeaderControls({ cta = false }: { cta?: boolean }) {
  const { status } = useSession();
  const authed = status === 'authenticated';
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1 @[30rem]/header:gap-3">
      <CommandMenuTrigger />
      {authed ? <UserProgressBadge /> : null}
      {authed ? <NotificationBell /> : null}
      <LanguageSwitcher />
      {cta ? <SiteCta /> : null}
      {cta && !authed ? null : <AuthButtons />}
      <ThemeToggle />
    </div>
  );
}

/**
 * The public bar's solid call-to-action, in the landing's style: a filled
 * foreground-colour block with an uppercase label. Signed out it starts Google
 * sign-in; signed in it goes to the workspace (the avatar menu stays beside it).
 */
export function SiteCta() {
  const { status } = useSession();
  const t = useTranslations('nav');
  const cta = navCta(status);
  const cls = cn('shrink-0 rounded-none px-4', archivalPrimaryButton);

  if (cta.action === 'pending') {
    // Fixed width so the bar does not shift when the session resolves.
    return (
      <div
        aria-hidden="true"
        className="hidden h-8 w-28 shrink-0 bg-muted @[40rem]/header:block"
      />
    );
  }
  if (cta.action === 'dashboard') {
    return (
      <Button asChild size="sm" className={cn(cls, 'hidden @[40rem]/header:inline-flex')}>
        <Link href={cta.href}>{t(cta.labelKey)}</Link>
      </Button>
    );
  }
  return (
    <Button size="sm" className={cls} onClick={() => signIn('google')}>
      {t(cta.labelKey)}
    </Button>
  );
}

export function SiteFooter() {
  const t = useTranslations('common');
  return (
    <footer className="border-t border-border bg-background px-4 py-2 md:px-6">
      <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <Image
            src="/cair-logo/fulllogo_nobuffer.png"
            alt="CAIR-Nepal"
            width={1280}
            height={314}
            className="opacity-70"
            // next/image warns when CSS overrides one dimension but not the
            // other; stating both keeps the intrinsic aspect ratio explicit.
            style={{ height: '1.25rem', width: 'auto' }}
            sizes="80px"
          />
          <span className="hidden sm:inline">
            {t('copyright', { year: new Date().getFullYear() })}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <a
            href="https://github.com/CAIRNepal/heritagegraph"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            className="p-1 transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            <Github className="h-3.5 w-3.5" />
          </a>
          <a
            href="mailto:info@cair-nepal.org"
            aria-label="Email"
            className="p-1 transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            <Mail className="h-3.5 w-3.5" />
          </a>
          <a
            href="https://www.cair-nepal.org/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="CAIR-Nepal"
            className="p-1 transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </footer>
  );
}

/**
 * The bar itself, so both shells share one set of paddings and borders: a flat
 * surface with a 1px hairline beneath it (DESIGN.md: no shadow, no blur).
 */
export function SiteBar({
  children,
  landing = false,
}: {
  children: React.ReactNode;
  /** The public pages' landing-style bar: taller, with a centred max-width row. */
  landing?: boolean;
}) {
  return (
    <header
      className={cn(
        '@container/header sticky top-0 z-40 border-b border-border bg-background',
        // Both heights come from `--site-header-h` so dependent offsets
        // (sticky sidebars, viewport-height pages) can track the bar.
        landing ? 'h-(--site-header-h)' : 'h-14',
      )}
      role="banner"
    >
      <div
        className={cn(
          'relative flex h-full items-center gap-2',
          landing ? 'mx-auto max-w-7xl gap-3 px-5 md:px-8' : 'px-4 md:px-6',
        )}
      >
        {children}
      </div>
    </header>
  );
}
