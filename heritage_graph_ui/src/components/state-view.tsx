'use client';

/**
 * One way to show loading, empty, error, not-found and forbidden states.
 *
 * Rules (see components/page-pattern.tsx for the wider pattern):
 *  - A failed request renders ONE StateView with a "Try again" action. GET
 *    failures are never also toasted; toasts are for the outcome of something
 *    the user did (saved, submitted, failed to submit).
 *  - Error and empty are different states. Never say "nothing here" when the
 *    request failed.
 *  - Loading shows nothing for the first 300 ms, so fast responses don't flash.
 *  - Text stays in foreground/muted colours; only the icon carries a tone.
 */

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  IconAlertTriangle,
  IconLock,
  IconMoodEmpty,
  IconSearch,
  type TablerIcon,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type StateKind = 'loading' | 'empty' | 'error' | 'not-found' | 'forbidden';

export interface StateAction {
  label: ReactNode;
  href?: string;
  onClick?: () => void;
}

interface StateViewProps {
  kind: StateKind;
  /** Defaults to the standard copy for the kind. */
  title?: ReactNode;
  body?: ReactNode;
  action?: StateAction;
  secondaryAction?: StateAction;
  /** `page` fills a route, `section` sits in a page, `inline` is one row. */
  size?: 'page' | 'section' | 'inline';
  className?: string;
}

const ICON: Record<Exclude<StateKind, 'loading'>, { Icon: TablerIcon; tone: string }> = {
  empty: { Icon: IconMoodEmpty, tone: 'text-muted-foreground' },
  error: { Icon: IconAlertTriangle, tone: 'text-destructive' },
  'not-found': { Icon: IconSearch, tone: 'text-muted-foreground' },
  forbidden: { Icon: IconLock, tone: 'text-muted-foreground' },
};

function ActionButton({ action, primary }: { action: StateAction; primary: boolean }) {
  const variant = primary ? 'default' : 'outline';
  if (action.href) {
    return (
      <Button asChild variant={variant}>
        <Link href={action.href}>{action.label}</Link>
      </Button>
    );
  }
  return (
    <Button type="button" variant={variant} onClick={action.onClick}>
      {action.label}
    </Button>
  );
}

/** Loading placeholder that appears only after 300 ms. */
function DelayedLoading({ size, className }: { size: StateViewProps['size']; className?: string }) {
  const t = useTranslations('states');
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 300);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div role="status" aria-live="polite" className={cn(size === 'page' ? 'py-24' : 'py-8', className)}>
      <span className="sr-only">{t('loading')}</span>
      {visible ? (
        <div className="mx-auto flex max-w-md flex-col gap-3" aria-hidden="true">
          <div className="h-5 w-2/3 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-full animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-5/6 animate-pulse rounded-md bg-muted" />
        </div>
      ) : null}
    </div>
  );
}

export function StateView({
  kind,
  title,
  body,
  action,
  secondaryAction,
  size = 'section',
  className,
}: StateViewProps) {
  const t = useTranslations('states');

  if (kind === 'loading') return <DelayedLoading size={size} className={className} />;

  const { Icon, tone } = ICON[kind];
  const heading = title ?? t(`${kind}.title`);
  const text = body ?? (t.has(`${kind}.body`) ? t(`${kind}.body`) : null);

  if (size === 'inline') {
    return (
      <div
        role={kind === 'error' ? 'alert' : undefined}
        className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 text-sm', className)}
      >
        <Icon className={cn('size-4 shrink-0', tone)} aria-hidden="true" />
        <span className="text-foreground">{heading}</span>
        {action ? <ActionButton action={action} primary={false} /> : null}
      </div>
    );
  }

  return (
    <div
      role={kind === 'error' ? 'alert' : undefined}
      className={cn(
        'mx-auto flex w-full flex-col items-center text-center',
        size === 'page'
          ? 'max-w-xl px-5 py-24'
          : 'rounded-2xl border border-dashed border-border p-8',
        className,
      )}
    >
      <Icon className={cn(size === 'page' ? 'size-10' : 'size-8', tone)} aria-hidden="true" />
      {size === 'page' ? (
        <h1 className="mt-5 font-serif text-3xl leading-tight tracking-[-0.01em] sm:text-4xl">
          {heading}
        </h1>
      ) : (
        <h2 className="mt-4 text-base font-semibold text-foreground">{heading}</h2>
      )}
      {text ? (
        <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted-foreground">{text}</p>
      ) : null}
      {action || secondaryAction ? (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {action ? <ActionButton action={action} primary /> : null}
          {secondaryAction ? <ActionButton action={secondaryAction} primary={false} /> : null}
        </div>
      ) : null}
    </div>
  );
}
