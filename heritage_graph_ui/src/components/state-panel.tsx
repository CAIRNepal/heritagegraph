'use client';

import { useTranslations } from 'next-intl';

import { StateView } from '@/components/state-view';

interface StatePanelProps {
  variant: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}

/**
 * Older name for {@link StateView} (section size), kept so existing callers
 * render the shared state design. New code should use StateView directly.
 */
export function StatePanel({ variant, title, description, onRetry, className }: StatePanelProps) {
  const t = useTranslations('states');
  return (
    <StateView
      kind={variant}
      title={title}
      body={description}
      action={variant === 'error' && onRetry ? { label: t('tryAgain'), onClick: onRetry } : undefined}
      className={className}
    />
  );
}
