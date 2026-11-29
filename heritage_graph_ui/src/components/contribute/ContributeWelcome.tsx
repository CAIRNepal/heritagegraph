'use client';

/**
 * What a signed-out visitor sees at /contribute.
 *
 * This used to be a single "Sign in to contribute" box — the right gate for a
 * contributor who already knows the platform, and a dead end for someone
 * deciding whether to take part. It now answers that person's questions
 * first (what can I add, what happens to it, what is asked of me), on the
 * shared page pattern, and puts the sign-in where they reach a decision.
 *
 * Every rule stated here is what the platform enforces: a record needs a
 * source to be accepted, each link carries the contributor's stated
 * confidence, caste / guthi / Kumari records need two reviewers, published
 * contributions are CC BY 4.0 and credited by name.
 */

import Link from 'next/link';
import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import {
  IconArrowRight,
  IconBrandGoogle,
  IconEdit,
  IconHelpCircle,
  IconLock,
  IconSchool,
  IconUser,
  IconPuzzle,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import {
  ClosingBand,
  PageHero,
  Points,
  QuestionGrid,
  ScreenCard,
  Spread,
  SpreadText,
} from '@/components/page-pattern';
import { ReviewPicture } from '@/components/home/HomePictures';
import { KNOWLEDGE_GROUPS, knowledgeGroupOf, type KnowledgeGroup } from '@/lib/knowledge-groups';
import { useOntology } from '@/lib/ontology';

interface ContributeWelcomeProps {
  /** Sign-in URL that returns the visitor to where they were going. */
  loginHref: string;
}

/** The form a contributor fills in, as a picture: the fields that are always asked. */
function FormPicture() {
  const t = useTranslations('contributeWelcome.form');
  const tGroups = useTranslations('nav.kbGroups');
  const confidence = ['certain', 'likely', 'uncertain', 'speculative'] as const;
  return (
    <ScreenCard label={t('caption')}>
      <div className="flex flex-col gap-5 p-5">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('kind')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(['places', 'beliefs', 'events', 'people'] as const).map((g, i) => (
              <span
                key={g}
                className={
                  i === 2
                    ? 'rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-medium text-primary'
                    : 'rounded-full border border-border bg-background px-3 py-1 text-xs'
                }
              >
                {tGroups(g)}
              </span>
            ))}
          </div>
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('name')}</p>
          <div className="mt-2 h-9 rounded-md border border-border bg-background" />
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            {t('source')} <span className="text-destructive">*</span>
          </p>
          <div className="mt-2 h-9 rounded-md border border-border bg-background" />
          <p className="mt-1 text-[0.7rem] text-muted-foreground">{t('sourceHint')}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('confidence')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {confidence.map((c) => (
              <span key={c} className="rounded-full border border-border bg-background px-3 py-1 text-xs">
                {t(`levels.${c}`)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </ScreenCard>
  );
}

/** Each group with the record types it holds, read from the ontology registry. */
function KindsPicture() {
  const tGroups = useTranslations('nav.kbGroups');
  const { registry } = useOntology();
  const groups = useMemo(() => {
    const out = new Map<KnowledgeGroup, string[]>();
    for (const c of Object.values(registry.classes)) {
      if (!c.navigable || c.key === 'entity') continue;
      const g = knowledgeGroupOf(c.key, c.category);
      if (g === 'evidence') continue;
      out.set(g, [...(out.get(g) ?? []), c.label]);
    }
    return KNOWLEDGE_GROUPS.filter((g) => out.has(g)).map((g) => ({
      group: g,
      labels: (out.get(g) ?? []).sort((a, b) => a.localeCompare(b)),
    }));
  }, [registry.classes]);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {groups.map(({ group, labels }) => (
        <div key={group} className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="font-medium">{tGroups(group)}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{labels.join(' · ')}</p>
        </div>
      ))}
    </div>
  );
}

export function ContributeWelcome({ loginHref }: ContributeWelcomeProps) {
  const t = useTranslations('contributeWelcome');

  const signIn = (
    <Button asChild size="lg">
      <Link href={loginHref}>
        <IconBrandGoogle className="size-4" aria-hidden="true" />
        {t('signIn')}
      </Link>
    </Button>
  );

  return (
    // Cancels the workspace shell's padding so the sections run edge to edge,
    // as they do on the front page.
    <div className="-mx-4 -my-4 flex flex-col md:-mx-6">
      <PageHero
        titleId="contribute-title"
        eyebrow={t('hero.eyebrow')}
        title={t('hero.title')}
        lede={t('hero.lede')}
        actions={
          <>
            {signIn}
            <Button asChild size="lg" variant="outline">
              <Link href="/heritage-museum">{t('hero.browse')}</Link>
            </Button>
          </>
        }
        note={t('hero.note')}
        aside={<FormPicture />}
      />

      <Spread
        labelledBy="carries-heading"
        textSurface="plain"
        pictureSurface="grid"
        text={
          <SpreadText title={t('carries.title')} titleId="carries-heading" lede={t('carries.lede')}>
            <Points
              items={[
                { title: t('carries.source.title'), body: t('carries.source.body') },
                { title: t('carries.confidence.title'), body: t('carries.confidence.body') },
                { title: t('carries.name.title'), body: t('carries.name.body') },
              ]}
            />
          </SpreadText>
        }
        picture={<ReviewPicture />}
      />

      <Spread
        reverse
        labelledBy="kinds-heading"
        textSurface="tint"
        pictureSurface="plain"
        text={
          <SpreadText title={t('kinds.title')} titleId="kinds-heading" lede={t('kinds.lede')}>
            <Button asChild variant="outline">
              <Link href="/heritage-museum">
                {t('kinds.cta')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </SpreadText>
        }
        picture={<KindsPicture />}
      />

      <QuestionGrid
        title={t('questions.title')}
        titleId="contribute-questions"
        items={[
          { icon: <IconSchool className="size-4.5" />, q: t('questions.expert.q'), a: t('questions.expert.a') },
          { icon: <IconPuzzle className="size-4.5" />, q: t('questions.partial.q'), a: t('questions.partial.a') },
          { icon: <IconEdit className="size-4.5" />, q: t('questions.change.q'), a: t('questions.change.a') },
          { icon: <IconUser className="size-4.5" />, q: t('questions.name.q'), a: t('questions.name.a') },
          { icon: <IconLock className="size-4.5" />, q: t('questions.sensitive.q'), a: t('questions.sensitive.a') },
          { icon: <IconHelpCircle className="size-4.5" />, q: t('questions.declined.q'), a: t('questions.declined.a') },
        ]}
      />

      <ClosingBand
        title={t('closing.title')}
        body={t('closing.body')}
        actions={
          <>
            <Button asChild size="lg" variant="secondary">
              <Link href={loginHref}>
                <IconBrandGoogle className="size-4" aria-hidden="true" />
                {t('signIn')}
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              <Link href="/terms">{t('closing.terms')}</Link>
            </Button>
          </>
        }
      />
    </div>
  );
}
