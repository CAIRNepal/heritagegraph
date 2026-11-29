'use client';

/**
 * The public shell: top bar, page, footer. No sidebar.
 *
 * Reading surfaces get this shell; the workspace keeps its sidebar. The bar
 * and footer come from `site-chrome`, the same ones the workspace renders, so
 * crossing between the two changes the page and nothing else. It is also used
 * by the root not-found page, so an unknown URL still looks like the site.
 *
 * `@container/main` on <main> is not decoration: tables and card grids size
 * themselves against it.
 */

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { ApiBaseWarning } from '@/components/api-base-warning';
import { CommandMenu } from '@/components/command-menu';
import { DegradedSchemaBanner } from '@/components/ontology/DegradedSchemaBanner';
import { HeaderControls, SiteBar, SiteFooter } from '@/components/site-chrome';
import { SiteNav } from '@/components/site-nav';
import { Toaster } from '@/components/ui/sonner';
import { ChatContextWrapper } from '@/providers/ChatContextWrapper';
import { OntologyProvider } from '@/lib/ontology/OntologyProvider';
import { PwaRegister } from '@/components/pwa-register';

/** First focusable element on every page: keyboard users skip the bar. */
export function SkipToContent() {
  const t = useTranslations('states');
  return (
    <a
      href="#main"
      className="sr-only z-[60] rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
    >
      {t('skipToContent')}
    </a>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <OntologyProvider>
      <PwaRegister />
      <div className="flex min-h-svh flex-col bg-background">
        <SkipToContent />
        <ApiBaseWarning />
        <DegradedSchemaBanner />

        <SiteBar>
          <SiteNav />
          <HeaderControls />
        </SiteBar>

        <main
          id="main"
          tabIndex={-1}
          className="@container/main flex min-h-0 flex-1 flex-col gap-3 px-4 py-4 outline-none md:px-6"
        >
          {children}
        </main>

        <SiteFooter />
      </div>

      <Toaster position="top-center" richColors closeButton expand toastOptions={{ duration: 4000 }} />
      <CommandMenu />
      {/* Visitor surface: its suggestions are visitor questions, not workspace ones. */}
      <ChatContextWrapper surface="public">
        <></>
      </ChatContextWrapper>
    </OntologyProvider>
  );
}
