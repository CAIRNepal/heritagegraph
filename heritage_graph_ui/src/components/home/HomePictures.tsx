'use client';

/**
 * The pictures that sit beside the front page's claims. Each one shows how
 * the platform actually behaves — the steps, the access levels, the people —
 * and says nothing the code and documentation do not support.
 */

import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  IconArrowDown,
  IconCircleCheck,
  IconEye,
  IconEyeOff,
  IconFileText,
  IconLock,
  IconPencil,
  IconUsers,
  IconWorld,
} from '@tabler/icons-react';

import { ScreenCard } from '@/components/page-pattern';
import { teamMembers } from '@/data/team';
import { cn } from '@/lib/utils';

/** Contribution → source → review → public graph. */
export function ReviewPicture() {
  const t = useTranslations('home.review.picture');
  const steps = [
    { key: 'draft', Icon: IconPencil },
    { key: 'source', Icon: IconFileText },
    { key: 'review', Icon: IconUsers },
    { key: 'public', Icon: IconWorld },
  ] as const;
  const confidence = ['certain', 'likely', 'uncertain', 'speculative'] as const;

  return (
    <div className="flex flex-col gap-0">
      {steps.map(({ key, Icon }, i) => (
        <div key={key} className="flex flex-col items-center">
          {i > 0 ? <IconArrowDown className="my-1.5 size-4 text-muted-foreground" aria-hidden="true" /> : null}
          {key === 'review' ? (
            <ScreenCard className="w-full">
              <div className="flex items-start gap-3 p-4">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t('review.title')}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{t('review.body')}</p>
                  <p className="mt-3 text-xs text-muted-foreground">{t('review.confidence')}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {confidence.map((c) => (
                      <span
                        key={c}
                        className="rounded-full border border-border bg-background px-2.5 py-0.5 text-xs"
                      >
                        {t(`confidence.${c}`)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </ScreenCard>
          ) : (
            <div className="flex w-full items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                <Icon className="size-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{t(`${key}.title`)}</p>
                <p className="text-xs text-muted-foreground">{t(`${key}.body`)}</p>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** The four access levels a record can carry, and who can see each. */
export function AccessPicture() {
  const t = useTranslations('home.access.picture');
  const tiers = [
    { key: 'public', Icon: IconEye, open: true },
    { key: 'restricted', Icon: IconLock, open: false },
    { key: 'community_only', Icon: IconUsers, open: false },
    { key: 'sensitive_indigenous', Icon: IconEyeOff, open: false },
  ] as const;
  return (
    <ScreenCard label={t('caption')}>
      <ul className="divide-y divide-border">
        {tiers.map(({ key, Icon, open }) => (
          <li key={key} className="flex items-start gap-3 px-5 py-4">
            <Icon
              className={cn('mt-0.5 size-4.5 shrink-0', open ? 'text-primary' : 'text-muted-foreground')}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t(`${key}.title`)}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{t(`${key}.body`)}</p>
            </div>
            {open ? (
              <IconCircleCheck className="size-4.5 shrink-0 text-primary" aria-label={t('inPublicGraph')} />
            ) : null}
          </li>
        ))}
      </ul>
    </ScreenCard>
  );
}

/** The core team, as photographs. */
export function TeamPicture() {
  const people = teamMembers.slice(0, 4);
  return (
    <ul className="mx-auto grid max-w-md grid-cols-2 gap-4">
      {people.map((p, i) => (
        <li
          key={p.name}
          className={cn(
            'rounded-xl border border-border bg-card p-2.5 pb-3 shadow-md',
            i % 2 === 0 ? '-rotate-[1.5deg]' : 'rotate-[1.5deg] translate-y-4',
          )}
        >
          <Link href={p.profileUrl} target="_blank" rel="noopener noreferrer" className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <span className="relative block aspect-[4/5] overflow-hidden rounded-md bg-muted">
              <Image src={p.image} alt={p.name} fill sizes="(max-width: 900px) 45vw, 14rem" className="object-cover" />
            </span>
            <span className="mt-2.5 block text-sm font-medium leading-tight">{p.name}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
              {p.role.split('|')[0].trim()}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
