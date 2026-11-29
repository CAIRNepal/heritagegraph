'use client';

/**
 * Dark mode, opt-in: a plain button that says what it does and whether it is
 * on. It lives in the footer (and the phone menu), not the top bar.
 */

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { Moon, Sun } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function ThemeToggle({ withLabel = false, className }: { withLabel?: boolean; className?: string }) {
  const t = useTranslations('common');
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !resolvedTheme) return null;
  const isDark = resolvedTheme === 'dark';
  const Icon = isDark ? Sun : Moon;
  return (
    <Button
      type="button"
      variant="ghost"
      size={withLabel ? 'sm' : 'icon'}
      aria-pressed={isDark}
      aria-label={withLabel ? undefined : t('darkMode')}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      className={cn(withLabel ? 'gap-2' : 'size-8', className)}
    >
      <Icon className="size-4" aria-hidden="true" />
      {withLabel ? t('darkMode') : null}
    </Button>
  );
}
