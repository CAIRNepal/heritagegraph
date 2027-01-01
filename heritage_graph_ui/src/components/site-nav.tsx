'use client';

/**
 * The left of the top bar: the menu and the brand, as on the landing site.
 *
 * WHY A MENU INSTEAD OF A ROW OF LINKS
 * The bar used to carry four links and an About dropdown beside the search,
 * the progress badge, notifications, language, theme, a call-to-action and the
 * account menu: thirteen controls in one row, and the two sites looked like
 * two products. The landing bar holds a menu, the brand, search and four
 * utilities; this bar now does the same, so crossing from one site to the
 * other changes the page and nothing else. Every destination the links held
 * is in the menu, grouped the way the footer groups them.
 *
 * The workspace shell also renders its sidebar trigger here, because that
 * shell has a sidebar to toggle.
 */

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ChevronRight, Menu } from 'lucide-react';

import { BrandMark } from '@/components/brand-mark';
import { replayBrandMotion } from '@/lib/brand-motion';
import { HgIcon, type HgIconName } from '@/components/hg-icon';
import { Wordmark } from '@/components/wordmark';
import { LanguageToggle } from '@/components/language-switcher';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

type Label = readonly ['nav' | 'siteFooter', string];

/** The menu, in the footer's groups. Every destination is a route in this app. */
const MENU_GROUPS: ReadonlyArray<{ title: string; links: ReadonlyArray<{ label: Label; href: string; icon: HgIconName; experimental?: boolean }> }> = [
  {
    title: 'explore',
    links: [
      { label: ['nav', 'heritageMuseum'], href: '/heritage-museum', icon: 'artifact' },
      { label: ['nav', 'stories'], href: '/stories', icon: 'manuscript', experimental: true },
      { label: ['siteFooter', 'atlas'], href: '/atlas', icon: 'map' },
      { label: ['nav', 'knowledgeHub'], href: '/knowledge/entity', icon: 'ontology' },
    ],
  },
  {
    title: 'contribute',
    links: [
      { label: ['nav', 'contribute'], href: '/contribute', icon: 'contribute' },
      { label: ['nav', 'mySubmissions'], href: '/contribute/my-contributions', icon: 'upload' },
      { label: ['nav', 'dashboard'], href: '/dashboard', icon: 'analytics' },
      { label: ['nav', 'contributors'], href: '/community/contributors', icon: 'person' },
    ],
  },
  {
    title: 'about',
    links: [
      { label: ['nav', 'about'], href: '/about', icon: 'help' },
      { label: ['nav', 'methods'], href: '/methods', icon: 'provenance' },
      { label: ['nav', 'team'], href: '/team', icon: 'community' },
      { label: ['nav', 'organizations'], href: '/community/organizations', icon: 'rest-house' },
    ],
  },
];

/** True when `href` is the current page or an ancestor of it. */
function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The bar's square, hairline-bordered control; every button in the bar shares it. */
export const barControlCls =
  'inline-flex h-11 shrink-0 items-center justify-center border border-border text-foreground transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

export function SiteNav({ withSidebarTrigger = false }: { withSidebarTrigger?: boolean }) {
  const t = useTranslations('nav');
  const tf = useTranslations('siteFooter');
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const label = ([ns, key]: Label) => (ns === 'nav' ? t(key) : tf(key));

  return (
    <div className="flex shrink-0 items-center gap-3">
      {withSidebarTrigger ? <SidebarTrigger className="size-11 rounded-none border-border bg-transparent shadow-none hover:border-foreground hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent" /> : null}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger aria-label={t('openMenu')} className={cn(barControlCls, 'gap-2 px-3')}>
          <Menu className="size-4" aria-hidden="true" />
          <span className="label-caps hidden @[40rem]/header:inline">{t('menu')}</span>
        </SheetTrigger>
        {/* Headings and destinations must never look alike: headings are small
            tracked caps on a hairline; destinations are bordered rows with an
            icon tile and a chevron. The panel is at most 22rem and leaves a strip
            of the page visible on phones. */}
        <SheetContent
          side="left"
          className="field-scope w-[min(22rem,calc(100vw-3rem))] gap-0 p-0 sm:max-w-none [&>button:last-child]:top-3 [&>button:last-child]:right-4 [&>button:last-child]:flex [&>button:last-child]:size-10 [&>button:last-child]:items-center [&>button:last-child]:justify-center [&>button:last-child]:border [&>button:last-child]:border-border [&>button:last-child]:opacity-100 [&>button:last-child]:hover:border-foreground"
        >
          <SheetTitle className="flex h-16 shrink-0 items-center gap-2.5 border-b border-border pr-16 pl-4">
            <BrandMark compact className="h-8 w-auto shrink-0" />
            <Wordmark className="truncate text-xl" />
          </SheetTitle>
          <nav aria-label={t('navigation')} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
            {MENU_GROUPS.map((g) => (
              <section key={g.title} aria-labelledby={`menu-${g.title}`} className="pt-5">
                <h2
                  id={`menu-${g.title}`}
                  className="label-caps mb-2.5 flex items-center gap-3 text-muted-foreground after:h-px after:flex-1 after:bg-border"
                >
                  {tf(g.title)}
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {g.links.map((l) => {
                    const active = isActive(pathname, l.href);
                    return (
                      <li key={l.href}>
                        <Link
                          href={l.href}
                          onClick={() => setOpen(false)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'group flex min-h-11 items-center gap-3 border border-border bg-card px-2.5 text-sm font-medium text-foreground transition-colors',
                            'hover:border-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            active && 'border-primary bg-primary/5',
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-7 shrink-0 items-center justify-center',
                              active ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
                            )}
                          >
                            <HgIcon name={l.icon} size={16} />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{label(l.label)}</span>
                          {l.experimental ? (
                            <span className="label-caps shrink-0 border border-border px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
                              {t('experimental')}
                            </span>
                          ) : null}
                          <ChevronRight
                            aria-hidden
                            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {/* Below lg the bar drops the language switch; it lives here instead.
                (The sheet is portalled out of the bar, so this keys to the
                viewport, as the bar's own switch does.) */}
            <section aria-labelledby="menu-language" className="grid justify-items-start pt-6 lg:hidden">
              <h2
                id="menu-language"
                className="label-caps mb-2.5 flex w-full items-center gap-3 text-muted-foreground after:h-px after:flex-1 after:bg-border"
              >
                {t('language')}
              </h2>
              <LanguageToggle />
            </section>
          </nav>
        </SheetContent>
      </Sheet>

      <Link
        href="/dashboard"
        aria-label={t('home')}
        className="flex shrink-0 items-center gap-2.5 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        onPointerEnter={(e) => replayBrandMotion(e.currentTarget)}
        onFocus={(e) => replayBrandMotion(e.currentTarget)}
      >
        <BrandMark animated compact className="h-10 w-auto" />
        {withSidebarTrigger ? (
          <span className="hidden font-serif text-2xl leading-none font-semibold tracking-[0.12em] text-brand-crimson uppercase @[30rem]/header:inline">
            {t('curatorWordmark')}
          </span>
        ) : (
          <Wordmark className="hidden text-2xl leading-none @[30rem]/header:inline" />
        )}
      </Link>
    </div>
  );
}
