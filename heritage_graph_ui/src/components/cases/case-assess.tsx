'use client';

import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDashed,
  GitCompareArrows,
  List,
  Minus,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Citations, SourceName } from '@/components/cases/case-sources';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { Assessment, CaseClaim, CaseFile, Stance } from '@/lib/cases/api';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

export const primaryButton = cn(
  archivalPrimaryButton,
  'h-11 bg-primary-fill text-primary-fill-foreground hover:bg-primary-fill/90',
);

const ASSESSMENTS: Assessment[] = ['agreed', 'contested', 'weak'];
const ASSESSMENT_ICONS: Record<Assessment, LucideIcon> = {
  agreed: CheckCheck,
  contested: GitCompareArrows,
  weak: CircleDashed,
};
// Crimson is for actions, so the two sides are told apart by teal, gold and an icon.
const STANCES: Record<Stance, { icon: LucideIcon; head: string }> = {
  supports: { icon: Check, head: 'bg-secondary text-secondary-foreground' },
  contradicts: { icon: X, head: 'bg-warning-soft text-warning-on-soft' },
  open: { icon: Minus, head: 'bg-muted text-foreground' },
};

export type Picks = Record<string, Assessment>;
/** Where the reader is: a claim's id, or the conclusion. */
export type Place = { claim: string } | 'conclusion';

/** The next claim without a choice, going round to the start; undefined when all are weighed. */
export function nextUnweighed(claims: CaseClaim[], picks: Picks, current: string) {
  const at = claims.findIndex((c) => c.id === current);
  return [...claims.slice(at + 1), ...claims.slice(0, at)].find((c) => !picks[c.id]);
}

interface AssessProps {
  file: CaseFile;
  picks: Picks;
  onPick: (id: string, assessment: Assessment) => void;
  place: Place;
  onPlace: (place: Place) => void;
}

/** Stage 3: one claim at a time, with the full list beside it. */
export function CaseAssess({ file, picks, onPick, place, onPlace }: AssessProps) {
  const t = useTranslations('cases');
  const [listOpen, setListOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // The panel is replaced in place, so take the reader to its start.
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, [place]);

  const go = (to: Place) => {
    moved.current = true;
    setListOpen(false);
    onPlace(to);
  };
  const list = <ClaimList file={file} picks={picks} place={place} onPlace={go} />;
  const total = file.claims.length;
  const done = file.claims.filter((c) => picks[c.id]).length;
  const index = place === 'conclusion' ? -1 : file.claims.findIndex((c) => c.id === place.claim);
  const claim = file.claims[index];

  return (
    <div className="grid items-start gap-x-12 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <nav
        aria-label={t('assess.all')}
        className="hidden border border-story-rule bg-story-panel lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto"
      >
        {list}
      </nav>
      <div className="min-w-0">
        <div className="flex min-h-11 items-center gap-2">
          <p className="mr-auto text-sm font-semibold tabular-nums">
            {claim ? t('assess.position', { n: index + 1, of: total }) : t('assess.finished')}
            <span className="block font-normal text-story-ink-soft sm:ml-2 sm:inline" role="status">
              {t('assess.progress', { done, of: total })}
            </span>
          </p>
          {claim && (
            <div className="hidden gap-2 sm:flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={t('assess.previous')}
                disabled={index === 0}
                onClick={() => go({ claim: file.claims[index - 1].id })}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={t('assess.nextInList')}
                disabled={index === total - 1}
                onClick={() => go({ claim: file.claims[index + 1].id })}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          )}
          <Sheet open={listOpen} onOpenChange={setListOpen}>
            <SheetTrigger asChild>
              <Button type="button" className={cn('h-11 lg:hidden', archivalSecondaryButton)}>
                <List aria-hidden />
                {t('assess.all')}
              </Button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              className="max-h-[85dvh] gap-0"
              // Choosing a claim moves focus to that claim, not back to this button.
              onCloseAutoFocus={(e) => {
                if (document.activeElement === heading.current) e.preventDefault();
              }}
            >
              <SheetHeader>
                <SheetTitle>{t('assess.all')}</SheetTitle>
                <SheetDescription>{t('assess.progress', { done, of: total })}</SheetDescription>
              </SheetHeader>
              <div className="overflow-y-auto border-t border-story-rule">{list}</div>
            </SheetContent>
          </Sheet>
        </div>
        <Progress aria-hidden value={(done / total) * 100} className="mt-2 h-1" />
        {claim ? (
          <Claim
            key={claim.id}
            file={file}
            claim={claim}
            picks={picks}
            headingRef={heading}
            onPick={(a) => onPick(claim.id, a)}
            onPlace={go}
          />
        ) : (
          <Conclusion file={file} picks={picks} headingRef={heading} onPlace={go} />
        )}
      </div>
    </div>
  );
}

interface ClaimListProps {
  file: CaseFile;
  picks: Picks;
  place: Place;
  onPlace: (place: Place) => void;
}

function ClaimList({ file, picks, place, onPlace }: ClaimListProps) {
  const t = useTranslations('cases');
  const row =
    'flex w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50';
  return (
    <>
      <ol>
        {file.claims.map((c) => {
          const pick = picks[c.id];
          const Icon = pick ? ASSESSMENT_ICONS[pick] : Circle;
          const here = place !== 'conclusion' && place.claim === c.id;
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-current={here ? 'true' : undefined}
                onClick={() => onPlace({ claim: c.id })}
                className={cn(row, here ? 'bg-secondary font-semibold text-secondary-foreground' : 'hover:bg-muted')}
              >
                <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', !pick && 'text-story-ink-soft')} />
                <span>
                  {c.text}
                  {pick && <span className="sr-only"> {t('assess.yours', { assessment: t(`assessment.${pick}`) })}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        aria-current={place === 'conclusion' ? 'true' : undefined}
        onClick={() => onPlace('conclusion')}
        className={cn(
          row,
          'border-t border-story-rule py-3.5 font-semibold text-story-accent',
          place === 'conclusion' ? 'bg-secondary' : 'hover:bg-muted',
        )}
      >
        <ArrowRight aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t('assess.conclusion')}
      </button>
    </>
  );
}

interface ClaimProps {
  file: CaseFile;
  claim: CaseClaim;
  picks: Picks;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onPick: (assessment: Assessment) => void;
  onPlace: (place: Place) => void;
}

function Claim({ file, claim, picks, headingRef, onPick, onPlace }: ClaimProps) {
  const t = useTranslations('cases');
  const verdict = useRef<HTMLDivElement>(null);
  const pick = picks[claim.id];
  const next = nextUnweighed(file.claims, picks, claim.id);
  const open = claim.accounts.filter((a) => a.stance === 'open');

  const choose = (value: string) => {
    if (!value) return; // pressing the chosen answer again keeps it
    onPick(value as Assessment);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() =>
      verdict.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }),
    );
  };

  return (
    <article aria-labelledby="case-claim">
      <h3
        id="case-claim"
        ref={headingRef}
        tabIndex={-1}
        className="mt-6 max-w-3xl scroll-mt-40 text-balance font-serif text-3xl font-semibold leading-tight outline-none md:text-4xl"
      >
        {claim.text}
      </h3>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Side file={file} claim={claim} stance="supports" />
        <Side file={file} claim={claim} stance="contradicts" />
        {open.length > 0 && (
          <div className="md:col-span-2">
            <Side file={file} claim={claim} stance="open" />
          </div>
        )}
      </div>

      <h4 id="case-choice" className="mt-8 text-lg font-semibold">
        {t('assess.choose')}
      </h4>
      <ToggleGroup
        type="single"
        value={pick ?? ''}
        onValueChange={choose}
        aria-labelledby="case-choice"
        className="mt-3 grid w-full items-stretch gap-3 md:grid-cols-3"
      >
        {ASSESSMENTS.map((a) => {
          const Icon = ASSESSMENT_ICONS[a];
          return (
            <ToggleGroupItem
              key={a}
              value={a}
              className="h-auto cursor-pointer items-start justify-start gap-3 whitespace-normal border border-input bg-story-panel p-4 text-left hover:border-foreground hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-story-panel data-[state=on]:text-foreground data-[state=on]:ring-1 data-[state=on]:ring-primary data-[state=on]:ring-inset"
            >
              <Icon aria-hidden className={cn('mt-0.5 size-5', pick === a ? 'text-primary' : 'text-story-ink-soft')} />
              <span>
                <span className="block text-base font-semibold">{t(`assessment.${a}`)}</span>
                <span className="mt-0.5 block font-normal text-story-ink-soft">{t(`meaning.${a}`)}</span>
              </span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>

      <div ref={verdict} aria-live="polite" className="scroll-mb-24">
        {pick && (
          <div className="mt-4 bg-secondary p-5 text-secondary-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200 md:p-6">
            <p className="text-lg font-semibold">
              {t(pick === claim.assessment ? 'assess.same' : 'assess.different', {
                assessment: t(`assessment.${claim.assessment}`),
              })}
            </p>
            <p className="mt-1 max-w-[65ch]">{claim.reason}</p>
            <Button
              type="button"
              className={cn('mt-5', primaryButton)}
              onClick={() => onPlace(next ? { claim: next.id } : 'conclusion')}
            >
              {t(next ? 'assess.nextClaim' : 'assess.toConclusion')}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function Side({ file, claim, stance }: { file: CaseFile; claim: CaseClaim; stance: Stance }) {
  const t = useTranslations('cases');
  const { icon: Icon, head } = STANCES[stance];
  const accounts = claim.accounts.filter((a) => a.stance === stance);
  return (
    <section aria-labelledby={`side-${stance}`} className="h-full border border-story-rule bg-story-panel">
      <h4 id={`side-${stance}`} className={cn(
          'flex items-center gap-2 px-4 py-2.5 font-semibold',
          accounts.length > 0 ? head : 'bg-muted text-story-ink-soft',
        )}>
        <Icon aria-hidden className="size-4" />
        {t(`stance.${stance}`)}
        <span className="ml-auto tabular-nums">{accounts.length}</span>
      </h4>
      {accounts.length > 0 ? (
        <ul className="divide-y divide-story-rule px-4">
          {accounts.map((a) => (
            <li key={a.source} className="py-3.5">
              <p>{a.says}</p>
              <p className="mt-1 text-sm text-story-ink-soft">
                <SourceName file={file} id={a.source} />, {a.locator}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3.5 text-story-ink-soft">{t(`none.${stance}`)}</p>
      )}
    </section>
  );
}

interface ConclusionProps {
  file: CaseFile;
  picks: Picks;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onPlace: (place: Place) => void;
}

function Conclusion({ file, picks, headingRef, onPlace }: ConclusionProps) {
  const t = useTranslations('cases');
  return (
    <article aria-labelledby="case-conclusion">
      <h3
        id="case-conclusion"
        ref={headingRef}
        tabIndex={-1}
        className="mt-6 scroll-mt-40 font-serif text-3xl font-semibold leading-tight outline-none md:text-4xl"
      >
        {t('assess.conclusion')}
      </h3>
      <ul className="mt-5 max-w-[65ch] space-y-5">
        {file.conclusion.map((line) => (
          <li key={line.text}>
            <p className="text-lg">{line.text}</p>
            <Citations file={file} items={line.citations} />
          </li>
        ))}
      </ul>
      <h4 className="mt-10 font-serif text-2xl font-semibold">{t('assess.byVerdict')}</h4>
      <div className="mt-4 grid items-start gap-x-8 gap-y-8 md:grid-cols-2">
        {ASSESSMENTS.map((a) => {
          const Icon = ASSESSMENT_ICONS[a];
          const claims = file.claims.filter((c) => c.assessment === a);
          if (claims.length === 0) return null;
          return (
            <section key={a} aria-labelledby={`verdict-${a}`} className={cn(a === 'contested' && 'md:row-span-2')}>
              <h5
                id={`verdict-${a}`}
                className="flex items-center gap-2 border-b border-story-ink pb-2 font-semibold"
              >
                <Icon aria-hidden className="size-5" />
                {t(`assessment.${a}`)}
                <span className="ml-auto tabular-nums">{claims.length}</span>
              </h5>
              <ul className="divide-y divide-story-rule">
                {claims.map((c) => {
                  const pick = picks[c.id];
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => onPlace({ claim: c.id })}
                        className="w-full cursor-pointer py-3 text-left outline-none hover:text-story-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        {c.text}
                        {pick && pick !== a && (
                          <Badge variant="outline" className="mt-1.5 flex text-story-ink-soft">
                            {t('assess.yours', { assessment: t(`assessment.${pick}`) })}
                          </Badge>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </article>
  );
}
