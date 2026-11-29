/**
 * Page pattern: the building blocks every HeritageGraph page is composed from.
 *
 * THE PATTERN
 * Each page answers, in order: what is this, what can I do here, how does it
 * work, can I trust it, who is behind it, what next. Each answer is one
 * section, and each section makes ONE claim and shows ONE picture of it — the
 * picture being the real thing (a record, a review card, a citation) wherever
 * possible, never decoration. The structure follows PadhaAI
 * (padha.cair-nepal.org), a sibling CAIR-Nepal project; the look stays
 * HeritageGraph's own sage palette and Fraunces headings.
 *
 *  - `PageHero`     — the claim in plain words, one primary action, and the
 *                     real screen beside it.
 *  - `Spread`       — two halves: the claim on one side, the picture on the
 *                     other. Alternates sides down the page.
 *  - `SpreadText`   — eyebrow, heading, one-line lede, then short points.
 *  - `Points`       — two or three short statements with an accent rule.
 *  - `QuestionGrid` — plain questions with plain answers.
 *  - `AudienceCards`— "work with us", one card per kind of reader.
 *  - `ClosingBand`  — the last screen: what to do next.
 *
 * Colours come only from theme tokens (globals.css). Surfaces vary by texture
 * (plain, tint, grid, dots), not by new colours.
 */
import type { ReactNode } from 'react';

import { Eyebrow } from '@/components/editorial';
import { cn } from '@/lib/utils';

/* ── Surfaces ──────────────────────────────────────────────────────────── */

export type Surface = 'plain' | 'tint' | 'grid' | 'dots' | 'card';

const SURFACE: Record<Surface, string> = {
  plain: 'bg-background',
  tint: 'bg-[color-mix(in_oklab,var(--primary)_5%,var(--background))]',
  card: 'bg-card',
  grid: 'bg-background bg-[linear-gradient(to_right,color-mix(in_oklab,var(--border)_70%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--border)_70%,transparent)_1px,transparent_1px)] bg-[size:28px_28px]',
  dots: 'bg-[color-mix(in_oklab,var(--muted)_55%,var(--background))] bg-[radial-gradient(color-mix(in_oklab,var(--muted-foreground)_28%,transparent)_1px,transparent_1px)] bg-[size:18px_18px]',
};

export function surfaceClass(surface: Surface) {
  return SURFACE[surface];
}

/* ── Hero ──────────────────────────────────────────────────────────────── */

interface PageHeroProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  /** The primary action, and at most one secondary. */
  actions?: ReactNode;
  /** One short line under the actions: who this is for, or what you need. */
  note?: ReactNode;
  /** The real screen this page is about. */
  aside?: ReactNode;
  /** Rendered behind everything, e.g. a photograph. */
  background?: ReactNode;
  surface?: Surface;
  /** `onImage` sets the type in white, for a hero over a photograph. */
  tone?: 'default' | 'onImage';
  className?: string;
  titleId?: string;
}

export function PageHero({
  eyebrow,
  title,
  lede,
  actions,
  note,
  aside,
  background,
  surface = 'tint',
  tone = 'default',
  className,
  titleId,
}: PageHeroProps) {
  const onImage = tone === 'onImage';
  return (
    <section
      aria-labelledby={titleId}
      className={cn('relative isolate overflow-hidden', surfaceClass(surface), className)}
    >
      <div
        className={cn(
          // The grid lets clicks through to the background (a photograph's
          // credit links) everywhere except its own two columns.
          'pointer-events-none relative mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-10 px-5 py-14 sm:px-6 md:py-20 lg:px-8 [&>*]:pointer-events-auto',
          aside ? '@4xl/main:grid-cols-[1.05fr_1fr] @4xl/main:gap-14' : '',
        )}
      >
        <div className="min-w-0">
          {eyebrow ? (
            <Eyebrow className={onImage ? 'text-white/75' : undefined}>{eyebrow}</Eyebrow>
          ) : null}
          <h1
            id={titleId}
            className={cn(
              'mt-3 max-w-[18ch] font-serif text-4xl leading-[1.05] tracking-[-0.015em] text-balance sm:text-5xl lg:text-6xl',
              onImage ? 'text-white' : 'text-foreground',
            )}
          >
            {title}
          </h1>
          {lede ? (
            <p
              className={cn(
                'mt-5 max-w-[52ch] text-base leading-relaxed sm:text-lg',
                onImage ? 'text-white/85' : 'text-muted-foreground',
              )}
            >
              {lede}
            </p>
          ) : null}
          {actions ? <div className="mt-8 flex flex-wrap items-center gap-3">{actions}</div> : null}
          {note ? (
            <p className={cn('mt-4 text-sm', onImage ? 'text-white/75' : 'text-muted-foreground')}>
              {note}
            </p>
          ) : null}
        </div>
        {aside ? <div className="min-w-0">{aside}</div> : null}
      </div>
      {/* After the content in DOM order, so keyboard focus reaches the claim
          and its actions before a background's own controls (photo credits,
          slideshow buttons). It is positioned behind them either way. */}
      {background}
    </section>
  );
}

/* ── Spread ────────────────────────────────────────────────────────────── */

interface SpreadProps {
  /** The claim: usually a `SpreadText`. */
  text: ReactNode;
  /** The picture of the claim. */
  picture: ReactNode;
  /** Picture on the left instead of the right. */
  reverse?: boolean;
  textSurface?: Surface;
  pictureSurface?: Surface;
  id?: string;
  labelledBy?: string;
  className?: string;
}

/**
 * Two halves of one screen. On a wide screen each half has its own ground, so
 * the claim and its picture read as facing pages; on a phone they stack, claim
 * first.
 */
export function Spread({
  text,
  picture,
  reverse = false,
  textSurface = 'plain',
  pictureSurface = 'tint',
  id,
  labelledBy,
  className,
}: SpreadProps) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      // `grid-cols-1` and `min-w-0` matter on a phone: an implicit column sizes
      // to its widest content, so one long line would push the section past
      // the screen edge.
      className={cn('grid w-full grid-cols-1 @4xl/main:grid-cols-2', className)}
    >
      <div
        className={cn(
          'flex min-w-0 items-center px-5 py-14 sm:px-8 md:py-20 @4xl/main:px-12 @6xl/main:px-16',
          surfaceClass(textSurface),
          reverse ? '@4xl/main:order-2' : '',
        )}
      >
        <div className="w-full max-w-xl @4xl/main:mx-auto">{text}</div>
      </div>
      <div
        className={cn(
          'flex min-w-0 items-center justify-center px-5 py-12 sm:px-8 md:py-16 @4xl/main:px-12',
          surfaceClass(pictureSurface),
          reverse ? '@4xl/main:order-1' : '',
        )}
      >
        <div className="w-full max-w-xl">{picture}</div>
      </div>
    </section>
  );
}

interface SpreadTextProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  titleId?: string;
  lede?: ReactNode;
  children?: ReactNode;
  /** Heading level; sections under a page hero are h2. */
  as?: 'h2' | 'h3';
}

export function SpreadText({ eyebrow, title, titleId, lede, children, as = 'h2' }: SpreadTextProps) {
  const Heading = as;
  return (
    <div>
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      <Heading
        id={titleId}
        className="mt-2 max-w-[20ch] font-serif text-3xl leading-[1.1] tracking-[-0.01em] text-balance sm:text-4xl"
      >
        {title}
      </Heading>
      {lede ? (
        <p className="mt-4 max-w-[52ch] leading-relaxed text-muted-foreground">{lede}</p>
      ) : null}
      {children ? <div className="mt-7">{children}</div> : null}
    </div>
  );
}

/* ── Points ────────────────────────────────────────────────────────────── */

export interface Point {
  title: ReactNode;
  body?: ReactNode;
  icon?: ReactNode;
}

/** Short statements, each under an accent rule. Two or three, not seven. */
export function Points({ items, className }: { items: Point[]; className?: string }) {
  return (
    <ul className={cn('flex flex-col gap-5', className)}>
      {items.map((p, i) => (
        <li key={i} className="flex gap-3 border-l-2 border-primary/70 pl-4">
          {p.icon ? <span className="mt-0.5 shrink-0 text-primary">{p.icon}</span> : null}
          <div>
            <p className="font-medium leading-snug text-foreground">{p.title}</p>
            {p.body ? (
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{p.body}</p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ── Questions ─────────────────────────────────────────────────────────── */

export interface Question {
  q: ReactNode;
  a: ReactNode;
  icon?: ReactNode;
}

interface QuestionGridProps {
  title: ReactNode;
  titleId?: string;
  items: Question[];
  surface?: Surface;
}

export function QuestionGrid({ title, titleId, items, surface = 'plain' }: QuestionGridProps) {
  return (
    <section aria-labelledby={titleId} className={cn('w-full', surfaceClass(surface))}>
      <div className="mx-auto w-full max-w-7xl px-5 py-16 sm:px-6 md:py-24 lg:px-8">
        <h2
          id={titleId}
          className="font-serif text-3xl leading-tight tracking-[-0.01em] sm:text-4xl"
        >
          {title}
        </h2>
        <div className="mt-10 grid gap-4 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
          {items.map((item, i) => (
            <div key={i} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
              {item.icon ? (
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  {item.icon}
                </span>
              ) : null}
              <h3 className={cn('font-semibold leading-snug', item.icon ? 'mt-4' : '')}>
                {item.q}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Audiences ─────────────────────────────────────────────────────────── */

export interface Audience {
  title: ReactNode;
  body: ReactNode;
  icon?: ReactNode;
}

/** One card per kind of reader. The first is set in the primary colour. */
export function AudienceCards({ items }: { items: Audience[] }) {
  return (
    <div className="grid gap-4">
      {items.map((a, i) => (
        <div
          key={i}
          className={cn(
            'rounded-2xl border p-6 shadow-sm',
            i === 0
              ? 'border-transparent bg-primary text-primary-foreground'
              : 'border-border bg-card text-card-foreground',
          )}
        >
          {a.icon ? (
            <span className={cn('block', i === 0 ? 'text-primary-foreground' : 'text-primary')}>
              {a.icon}
            </span>
          ) : null}
          <h3 className={cn('font-semibold', a.icon ? 'mt-3' : '')}>{a.title}</h3>
          <p
            className={cn(
              'mt-1 text-sm leading-relaxed',
              i === 0 ? 'text-primary-foreground/85' : 'text-muted-foreground',
            )}
          >
            {a.body}
          </p>
        </div>
      ))}
    </div>
  );
}

/* ── Closing ───────────────────────────────────────────────────────────── */

interface ClosingBandProps {
  title: ReactNode;
  body?: ReactNode;
  actions: ReactNode;
  aside?: ReactNode;
}

/** The last screen of a page: what to do next. */
export function ClosingBand({ title, body, actions, aside }: ClosingBandProps) {
  return (
    <section className="w-full bg-primary text-primary-foreground">
      <div className="mx-auto grid w-full max-w-7xl items-center gap-10 px-5 py-16 sm:px-6 md:py-20 lg:px-8 @4xl/main:grid-cols-2">
        <div>
          <h2 className="font-serif text-3xl leading-tight tracking-[-0.01em] text-balance sm:text-4xl">
            {title}
          </h2>
          {body ? (
            <p className="mt-4 max-w-[52ch] leading-relaxed text-primary-foreground/85">{body}</p>
          ) : null}
          <div className="mt-8 flex flex-wrap items-center gap-3">{actions}</div>
        </div>
        {aside ? <div>{aside}</div> : null}
      </div>
    </section>
  );
}

/* ── Picture frame ─────────────────────────────────────────────────────── */

/** A card that holds a piece of real interface shown as a picture. */
export function ScreenCard({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  /** Small caption above the card, e.g. "What a reviewer sees". */
  label?: ReactNode;
}) {
  return (
    <figure className={cn('m-0', className)}>
      {label ? (
        <figcaption className="mb-3 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </figcaption>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-[0_24px_60px_-32px_rgba(0,0,0,0.35)]">
        {children}
      </div>
    </figure>
  );
}

/* ── Page header (utility pages) ───────────────────────────────────────── */

interface PageHeaderProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  /** At most one primary and one secondary action. */
  actions?: ReactNode;
  titleId?: string;
  className?: string;
}

/**
 * The top of every page that is not a marketing page: lists, the record
 * page, methods, researchers, the contribute hub, workspace pages, legal.
 * Marketing pages use `PageHero`.
 */
export function PageHeader({ eyebrow, title, lede, actions, titleId, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'mb-8 flex flex-col gap-4 border-b border-border pb-6 @3xl/main:flex-row @3xl/main:items-end @3xl/main:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h1
          id={titleId}
          className="mt-2 font-serif text-3xl leading-tight tracking-[-0.01em] text-balance sm:text-4xl"
        >
          {title}
        </h1>
        {lede ? <p className="mt-3 max-w-[60ch] text-muted-foreground">{lede}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-3">{actions}</div> : null}
    </header>
  );
}
