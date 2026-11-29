'use client';

/**
 * The front page.
 *
 * Built on the shared page pattern (`components/page-pattern.tsx`): each
 * section answers one question a first-time visitor has, with one claim and
 * one picture of it, in this order —
 *
 *  1. What is this?            The claim, a search box, and one real record.
 *  2. What can I do with it?   Find, follow, check — each shown on real data.
 *  3. How does it get in?      The review path a contribution takes.
 *  4. What is in it?           Nepal's World Heritage places, then Lumbini.
 *  5. Is anything held back?   The access levels, and who can see what.
 *  6. Questions.               Plain answers, including the unfinished parts.
 *  7. Who is behind it?        The team.
 *  8. How do I take part?      One card per kind of reader.
 *  9. What next?               Explore or contribute.
 *
 * Nothing on the page is written to illustrate: the record, the search result
 * and the citation are read from the corpus the museum serves, and every claim
 * about review and access is what the code enforces.
 */

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  IconArrowRight,
  IconBooks,
  IconBuildingBank,
  IconDatabase,
  IconLicense,
  IconMail,
  IconShieldCheck,
  IconUsersGroup,
  IconWorldSearch,
  IconHeartHandshake,
  IconSchool,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { Eyebrow } from '@/components/editorial';
import {
  AudienceCards,
  ClosingBand,
  PageHero,
  Points,
  QuestionGrid,
  Spread,
  SpreadText,
} from '@/components/page-pattern';
import { FeaturedRecordCard } from '@/components/unesco/FeaturedRecordCard';
import { HeroActions } from '@/components/unesco/HeroActions';
import { HeroPhotographs } from '@/components/unesco/HeroPhotographs';
import { CardWeb } from '@/components/unesco/CardWeb';
import { PropertyPhotograph, ZoneCollection } from '@/components/unesco/entry-sections';
import { KATHMANDU_VALLEY, LUMBINI } from '@/lib/unesco/ground-truth';
import { museumHref } from '@/lib/unesco/graph-bindings';
import type { CorpusHit, FeaturedRecord } from '@/lib/unesco/featured-record';
import { wideColumn } from '@/lib/design';
import { getPublicApiUrl } from '@/lib/api-base';
import { publicSparqlEndpoint } from '@/lib/provenance';

import { ExploreTabs } from './ExploreTabs';
import { AccessPicture, ReviewPicture, TeamPicture } from './HomePictures';

interface HomePageProps {
  featured: FeaturedRecord | null;
  searchTerm: string;
  hits: CorpusHit[];
}

export function HomePage({ featured, searchTerm, hits }: HomePageProps) {
  const t = useTranslations('home');
  const tEntry = useTranslations('unescoEntry');
  const sparqlUrl = publicSparqlEndpoint(getPublicApiUrl());

  return (
    <div className="flex flex-col">
      {/* ── 1. What is this ── */}
      <PageHero
        titleId="home-title"
        tone="onImage"
        surface="plain"
        className="min-h-[min(92vh,56rem)] content-center"
        background={
          <HeroPhotographs fill>
            {/* Scrims: dark behind the type on the left, fading out before the
                bottom edge so the photograph dissolves into the page. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.6)_0%,rgba(0,0,0,0.5)_50%,rgba(0,0,0,0.25)_78%,transparent_100%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(0,0,0,0.5)_0%,rgba(0,0,0,0.25)_45%,transparent_75%)] [mask-image:linear-gradient(to_bottom,#000_0%,#000_55%,transparent_90%)]"
            />
          </HeroPhotographs>
        }
        eyebrow={t('hero.eyebrow')}
        title={t('hero.title')}
        lede={t('hero.lede')}
        actions={<HeroActions variant="onImage" />}
        note={t('hero.note')}
        aside={
          featured ? (
            <FeaturedRecordCard record={featured} className="mx-auto max-w-md" />
          ) : null
        }
      />

      {/* ── 2. Find, follow, check ── */}
      {featured ? <ExploreTabs featured={featured} searchTerm={searchTerm} hits={hits} /> : null}

      {/* ── 3. How a record gets in ── */}
      <Spread
        labelledBy="review-heading"
        textSurface="tint"
        pictureSurface="plain"
        text={
          <SpreadText
            eyebrow={t('review.eyebrow')}
            title={t('review.title')}
            titleId="review-heading"
            lede={t('review.lede')}
          >
            <Points
              items={[
                { title: t('review.points.source.title'), body: t('review.points.source.body') },
                { title: t('review.points.two.title'), body: t('review.points.two.body') },
                { title: t('review.points.imports.title'), body: t('review.points.imports.body') },
              ]}
            />
            <Button asChild variant="outline" className="mt-8">
              <Link href="/methods">
                {t('review.methods')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </SpreadText>
        }
        picture={<ReviewPicture />}
      />

      {/* ── 4. What is in it: the World Heritage places ── */}
      <section aria-labelledby="zones-heading" className="w-full py-16 md:py-24">
        <div className={`${wideColumn} mb-10`}>
          <Eyebrow>{tEntry('inscribedYear', { year: KATHMANDU_VALLEY.yearInscribed })}</Eyebrow>
          <h2
            id="zones-heading"
            className="mt-2 max-w-[22ch] font-serif text-3xl leading-tight text-balance sm:text-4xl"
          >
            {tEntry('zonesHeadingPlain')}
          </h2>
          <p className="mt-4 max-w-[64ch] leading-relaxed text-muted-foreground">
            {tEntry('zonesPlainNote')}
          </p>
        </div>
        <div className={wideColumn}>
          <CardWeb>
            <ZoneCollection layout="grid" headingLevel={3} />
          </CardWeb>
        </div>
      </section>

      <Spread
        reverse
        labelledBy="lumbini-heading"
        textSurface="plain"
        pictureSurface="tint"
        text={
          <SpreadText
            eyebrow={tEntry('culturalHeading')}
            title={tEntry('properties.lumbini')}
            titleId="lumbini-heading"
            lede={tEntry('lumbiniLede')}
          >
            <p className="text-sm text-muted-foreground">
              {tEntry('inscribedYear', { year: LUMBINI.yearInscribed })}
            </p>
            <Button asChild className="mt-6">
              <Link href={museumHref('lumbini')}>
                {tEntry('openInMuseum')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </SpreadText>
        }
        picture={
          <PropertyPhotograph
            subjectKey="lumbini"
            alt={tEntry('photographOf', { name: tEntry('properties.lumbini') })}
            aspect="4 / 3"
            sizes="(max-width: 900px) 92vw, 36rem"
            creditPlacement="below"
            className="rounded-2xl shadow-[0_24px_60px_-28px_rgba(0,0,0,0.45)]"
          />
        }
      />

      {/* ── 5. Is anything held back ── */}
      <Spread
        labelledBy="access-heading"
        textSurface="plain"
        pictureSurface="dots"
        text={
          <SpreadText
            eyebrow={t('access.eyebrow')}
            title={t('access.title')}
            titleId="access-heading"
            lede={t('access.lede')}
          >
            <Points
              items={[
                { title: t('access.points.public.title'), body: t('access.points.public.body') },
                { title: t('access.points.withheld.title'), body: t('access.points.withheld.body') },
              ]}
            />
          </SpreadText>
        }
        picture={<AccessPicture />}
      />

      {/* ── 6. Questions ── */}
      <QuestionGrid
        title={t('questions.title')}
        titleId="questions-heading"
        surface="tint"
        items={[
          { icon: <IconBooks className="size-4.5" />, q: t('questions.what.q'), a: t('questions.what.a') },
          { icon: <IconDatabase className="size-4.5" />, q: t('questions.from.q'), a: t('questions.from.a') },
          { icon: <IconLicense className="size-4.5" />, q: t('questions.cite.q'), a: t('questions.cite.a') },
          { icon: <IconShieldCheck className="size-4.5" />, q: t('questions.wrong.q'), a: t('questions.wrong.a') },
          {
            icon: <IconWorldSearch className="size-4.5" />,
            q: t('questions.query.q'),
            a: (
              <>
                {t('questions.query.a')}{' '}
                <a
                  href={sparqlUrl}
                  className="break-all font-mono text-xs text-primary underline underline-offset-4"
                >
                  {sparqlUrl}
                </a>
              </>
            ),
          },
          { icon: <IconUsersGroup className="size-4.5" />, q: t('questions.consent.q'), a: t('questions.consent.a') },
        ]}
      />

      {/* ── 7. Who is behind it ── */}
      <Spread
        reverse
        labelledBy="team-heading"
        textSurface="plain"
        pictureSurface="tint"
        text={
          <SpreadText
            title={t('team.title')}
            titleId="team-heading"
            lede={t('team.lede')}
          >
            <Button asChild variant="outline">
              <Link href="/team">
                {t('team.cta')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </SpreadText>
        }
        picture={<TeamPicture />}
      />

      {/* ── 8. Taking part ── */}
      <Spread
        labelledBy="with-us-heading"
        textSurface="tint"
        pictureSurface="plain"
        text={
          <SpreadText title={t('withUs.title')} titleId="with-us-heading" lede={t('withUs.lede')}>
            <Button asChild variant="outline">
              <a href="mailto:info@cair-nepal.org">
                <IconMail className="size-4" aria-hidden="true" />
                {t('withUs.cta')}
              </a>
            </Button>
          </SpreadText>
        }
        picture={
          <AudienceCards
            items={[
              { icon: <IconHeartHandshake className="size-6" />, title: t('withUs.communities.title'), body: t('withUs.communities.body') },
              { icon: <IconSchool className="size-6" />, title: t('withUs.researchers.title'), body: t('withUs.researchers.body') },
              { icon: <IconBuildingBank className="size-6" />, title: t('withUs.institutions.title'), body: t('withUs.institutions.body') },
            ]}
          />
        }
      />

      {/* Photographs are CC BY-SA: the credits must be reachable from the page. */}
      <div className={`${wideColumn} py-8`}>
        <p className="text-xs text-muted-foreground">
          {tEntry('photoCreditLine')}{' '}
          <Link
            href="/about#image-credits"
            className="text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {tEntry('photoCreditLink')} →
          </Link>
        </p>
      </div>

      {/* ── 9. What next ── */}
      <ClosingBand
        title={t('closing.title')}
        body={t('closing.body')}
        actions={
          <>
            <Button asChild variant="secondary" size="lg">
              <Link href="/heritage-museum">
                {t('closing.explore')}
                <IconArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              <Link href="/contribute">{t('closing.contribute')}</Link>
            </Button>
          </>
        }
      />
    </div>
  );
}
