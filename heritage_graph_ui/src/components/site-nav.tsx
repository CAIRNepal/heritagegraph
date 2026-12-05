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
import { Menu } from 'lucide-react';

import { BrandMark } from '@/components/brand-mark';
import { LanguageToggle } from '@/components/language-switcher';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

type Label = readonly ['nav' | 'siteFooter', string];

/** The menu, in the footer's groups. Every destination is a route in this app. */
const MENU_GROUPS: ReadonlyArray<{ title: string; links: ReadonlyArray<{ label: Label; href: string }> }> = [
  {
    title: 'explore',
    links: [
      { label: ['nav', 'heritageMuseum'], href: '/heritage-museum' },
      { label: ['nav', 'stories'], href: '/stories' },
      { label: ['siteFooter', 'atlas'], href: '/atlas' },
      { label: ['siteFooter', 'unesco'], href: '/unesco' },
      { label: ['nav', 'knowledgeHub'], href: '/knowledge/entity' },
    ],
  },
  {
    title: 'contribute',
    links: [
      { label: ['nav', 'contribute'], href: '/contribute' },
      { label: ['nav', 'mySubmissions'], href: '/contribute/my-contributions' },
      { label: ['nav', 'dashboard'], href: '/dashboard' },
      { label: ['nav', 'contributors'], href: '/community/contributors' },
    ],
  },
  {
    title: 'about',
    links: [
      { label: ['nav', 'about'], href: '/about' },
      { label: ['nav', 'methods'], href: '/methods' },
      { label: ['nav', 'team'], href: '/team' },
      { label: ['nav', 'organizations'], href: '/community/organizations' },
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
        <SheetContent side="left" className="field-scope w-full max-w-sm gap-0 overflow-y-auto p-0">
          <SheetTitle className="flex items-center gap-2.5 px-6 pt-6 pb-2">
            <BrandMark className="h-9 w-auto" />
            <span className="font-serif text-xl tracking-tight">HeritageGraph</span>
          </SheetTitle>
          <nav aria-label={t('navigation')} className="flex flex-col gap-6 px-6 py-5">
            {MENU_GROUPS.map((g) => (
              <section key={g.title} aria-labelledby={`menu-${g.title}`}>
                <h2 id={`menu-${g.title}`} className="label-caps mb-1.5 text-muted-foreground">
                  {tf(g.title)}
                </h2>
                <ul className="flex flex-col">
                  {g.links.map((l) => {
                    const active = isActive(pathname, l.href);
                    return (
                      <li key={l.href}>
                        <Link
                          href={l.href}
                          onClick={() => setOpen(false)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex min-h-10 items-center gap-2 text-sm underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            active ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {/* The current page is marked with a filled square, not colour alone. */}
                          <span aria-hidden className={cn('size-1.5 shrink-0', active ? 'bg-primary' : 'bg-transparent')} />
                          {label(l.label)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </nav>

          {/* Below lg the bar drops the language switch; it lives here instead,
              as on the landing site. (The sheet is portalled out of the bar, so
              this keys to the viewport, as the bar's own switch does.) */}
          <section className="mx-6 grid justify-items-start gap-3 border-t border-border py-6 lg:hidden">
            <h2 className="label-caps text-muted-foreground">{t('language')}</h2>
            <LanguageToggle />
          </section>
        </SheetContent>
      </Sheet>

      <Link
        href="/"
        aria-label={t('home')}
        className="flex shrink-0 items-center gap-2.5 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <BrandMark className="h-9 w-auto" />
        <span className="hidden font-serif text-xl leading-none tracking-tight text-foreground @[30rem]/header:inline">
          HeritageGraph
        </span>
      </Link>
    </div>
  );
}
