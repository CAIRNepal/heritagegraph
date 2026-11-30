'use client';

/**
 * About: what HeritageGraph is for, how its data is governed, what it is
 * built on, who makes it, and where the photographs come from.
 *
 * Built on the shared page pattern (one claim beside one picture per
 * section). The interactive schema graph that used to sit here lives at
 * /graphview, linked from the researchers' page; the photograph credits stay
 * here because the front page links to them (CC BY-SA attribution).
 */

import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { IconArrowRight, IconExternalLink, IconMail } from '@tabler/icons-react';

import { TeamPicture } from '@/components/home/HomePictures';
import {
  ClosingBand,
  PageHero,
  Points,
  ScreenCard,
  Spread,
  SpreadText,
} from '@/components/page-pattern';
import { Button } from '@/components/ui/button';
import { ImageCreditsList } from '@/components/unesco/SourcedFacts';
import { ProvenanceFooter } from '@/components/unesco/entry-sections';
import { wideColumn } from '@/lib/design';
import { KATHMANDU_VALLEY } from '@/lib/unesco/ground-truth';

const REPOSITORY_URL = 'https://github.com/CAIRNepal/heritagegraph';

/** Subjects whose photographs the front page shows; their credits are below. */
const CREDITED_SUBJECTS = [...(KATHMANDU_VALLEY.monumentZones ?? []).map((z) => z.key), 'lumbini'] as const;

/** Standards and vocabularies the model reuses. */
const STANDARDS = ['cidoc', 'crminf', 'linkml', 'shacl', 'skos', 'voidDcat'] as const;

export default function AboutPage() {
  const t = useTranslations('about');
  const ta = useTranslations('aboutPage');

  return (
    <div className="-mx-4 -my-4 flex flex-col md:-mx-6">
      <PageHero
        titleId="about-title"
        eyebrow={t('eyebrow')}
        title={ta('title')}
        lede={t('hero.description')}
        actions={
          <>
            <Button asChild size="lg">
              <Link href="/heritage-museum">
                {ta('explore')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/methods">{t('hero.methods')}</Link>
            </Button>
          </>
        }
      />

      {/* Why it exists, and how its data is governed. */}
      <Spread
        labelledBy="mission-heading"
        textSurface="plain"
        pictureSurface="tint"
        text={
          <SpreadText title={t('mission.title')} titleId="mission-heading" lede={t('mission.paragraph1')}>
            <Points
              items={[
                { title: t('data.provenance.term'), body: t('data.provenance.definition') },
                { title: t('data.access.term'), body: t('data.access.definition') },
                { title: t('data.licensing.term'), body: t('data.licensing.definition') },
              ]}
            />
          </SpreadText>
        }
        picture={
          <ScreenCard label={t('standards.title')}>
            <dl className="divide-y divide-border">
              {STANDARDS.map((key) => (
                <div key={key} className="grid gap-0.5 px-5 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
                  <dt className="font-mono text-xs font-medium">{t(`standards.${key}.name`)}</dt>
                  <dd className="text-sm text-muted-foreground">{t(`standards.${key}.role`)}</dd>
                </div>
              ))}
            </dl>
          </ScreenCard>
        }
      />

      {/* Who makes it. */}
      <Spread
        reverse
        labelledBy="cair-heading"
        textSurface="tint"
        pictureSurface="plain"
        text={
          <SpreadText eyebrow={t('cair.subtitle')} title={t('cair.title')} titleId="cair-heading" lede={t('cair.description')}>
            <Image
              src="/cair-logo/fulllogo_nobuffer.png"
              alt="CAIR-Nepal"
              width={180}
              height={72}
              className="h-auto w-36 opacity-90 dark:invert"
              sizes="144px"
            />
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild variant="outline">
                <Link href="/team">
                  {ta('meetTeam')}
                  <IconArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild variant="ghost">
                <a href="https://www.cair-nepal.org/" target="_blank" rel="noopener noreferrer">
                  {t('cair.website')}
                  <IconExternalLink className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </div>
          </SpreadText>
        }
        picture={<TeamPicture />}
      />

      {/* Photograph credits: the front page links here. */}
      <section id="image-credits" aria-labelledby="image-credits-heading" className={`${wideColumn} scroll-mt-20 py-16`}>
        <h2 id="image-credits-heading" className="sr-only">
          {ta('credits')}
        </h2>
        <div className="mx-auto max-w-3xl">
          <ImageCreditsList subjectKeys={CREDITED_SUBJECTS} />
        </div>
        <div className="mt-10">
          <ProvenanceFooter />
        </div>
        <div className="mx-auto mt-8 flex max-w-3xl flex-col gap-3 border-t border-border pt-8 text-xs leading-relaxed text-muted-foreground">
          <p>
            <span className="text-foreground">{t('openSource.title')}</span> {t('openSource.description')}
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">
              {t('openSource.viewSource')} ↗
            </a>
            <Link href="/researchers#cite" className="text-primary underline-offset-4 hover:underline">
              {t('openSource.howToCite')} →
            </Link>
          </div>
        </div>
      </section>

      <ClosingBand
        title={t('cta.title')}
        body={t('cta.description')}
        actions={
          <>
            <Button asChild variant="secondary" size="lg">
              <Link href="/contribute">{t('cta.contribute')}</Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              <a href="mailto:info@cair-nepal.org">
                <IconMail className="size-4" aria-hidden="true" />
                {ta('writeToUs')}
              </a>
            </Button>
          </>
        }
      />
    </div>
  );
}
