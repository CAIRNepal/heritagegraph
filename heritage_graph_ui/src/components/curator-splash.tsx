'use client';

/**
 * Branded splash for the curator app (the signed-in `(dashboard)` shell).
 *
 * It is server-rendered visible so it covers the first paint, then leaves once
 * the session has resolved and the brand fonts are in, with a short floor so it
 * never flickers and a ceiling so it never traps anyone. It shows once per
 * browser tab: the inline script in the root layout marks `<html>` with
 * `data-hg-splash="seen"` before paint on later hard loads, and CSS in
 * globals.css hides it, so there is no flash.
 *
 * Only for the first load of the shell. Data fetches and route changes use
 * their own contextual loading states, never this screen.
 */

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { BrandMark } from '@/components/brand-mark';
import { Wordmark } from '@/components/wordmark';
import { cn } from '@/lib/utils';

export const SPLASH_STORAGE_KEY = 'hg-curator-splash';

/** Long enough to read the mark and name; short enough not to be a toll. */
const MIN_VISIBLE_MS = 1100;
/** Never hold the app hostage to a slow session or font request. */
const MAX_VISIBLE_MS = 4000;
/** Matches the exit transition in globals.css (.hg-splash). */
const EXIT_MS = 480;

type Phase = 'showing' | 'leaving' | 'gone';

function markSeen() {
  try {
    sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
  } catch {
    // Storage can be blocked (private mode, policy); the splash just shows again.
  }
  document.documentElement.dataset.hgSplash = 'seen';
}

export function CuratorSplash() {
  const t = useTranslations('curatorSplash');
  const { status } = useSession();
  const [phase, setPhase] = useState<Phase>('showing');
  const [minElapsed, setMinElapsed] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);

  // Already shown in this tab: leave at once, no exit animation.
  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(SPLASH_STORAGE_KEY) === '1';
    } catch {
      seen = false;
    }
    if (seen) {
      setPhase('gone');
      return;
    }

    const minTimer = window.setTimeout(() => setMinElapsed(true), MIN_VISIBLE_MS);
    const maxTimer = window.setTimeout(() => setPhase((p) => (p === 'showing' ? 'leaving' : p)), MAX_VISIBLE_MS);

    if (document.fonts?.ready) {
      document.fonts.ready.then(() => setFontsReady(true)).catch(() => setFontsReady(true));
    } else {
      setFontsReady(true);
    }

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  // Ready: the session is known, the faces are loaded and the floor has passed.
  useEffect(() => {
    if (phase !== 'showing') return;
    if (minElapsed && fontsReady && status !== 'loading') setPhase('leaving');
  }, [phase, minElapsed, fontsReady, status]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    markSeen();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setPhase('gone'), reduce ? 0 : EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'gone') return null;

  return (
    <div
      className={cn(
        'hg-splash fixed inset-0 z-[100] flex flex-col items-center bg-background text-foreground',
        phase === 'leaving' && 'hg-splash-leaving pointer-events-none',
      )}
      role="status"
      aria-live="polite"
      aria-busy={phase === 'showing'}
    >
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <BrandMark detailed className="hg-splash-mark size-28 md:size-32" />

        <div className="hg-splash-rise mt-8 flex flex-col items-center">
          <Wordmark className="text-4xl leading-none md:text-5xl" />
          <span className="mt-4 text-base font-medium tracking-wide text-foreground md:text-lg">
            {t('appName')}
          </span>
          <p className="mt-3 max-w-[34ch] text-pretty text-sm leading-relaxed text-muted-foreground">
            {t('description')}
          </p>
        </div>

        <div className="hg-splash-rise hg-splash-rise-late mt-10 flex flex-col items-center gap-3">
          <span className="hg-splash-track" aria-hidden="true" />
          <span className="text-xs text-muted-foreground">{t('status')}</span>
        </div>
      </div>

      <footer className="hg-splash-rise hg-splash-rise-late flex flex-col items-center gap-1 px-6 pb-[max(2rem,env(safe-area-inset-bottom))] text-center">
        <span className="text-sm text-muted-foreground">
          {t.rich('initiative', {
            org: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </span>
        <span className="text-xs text-muted-foreground">{t('standard')}</span>
      </footer>
    </div>
  );
}
