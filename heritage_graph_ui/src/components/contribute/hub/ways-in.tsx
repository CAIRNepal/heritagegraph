"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  IconArrowDown,
  IconArrowRight,
  IconBooks,
  IconFileUpload,
  IconPencil,
  IconPencilPlus,
  IconShieldCheck,
} from "@tabler/icons-react";

import { cn } from "@/lib/utils";

import { iconFor, type ContributionIntent, type TablerIcon } from "./type-catalog";

interface WayPanelProps {
  href: string;
  icon: TablerIcon;
  title: string;
  body: string;
  cta: string;
}

/** A secondary way in: icon, title, one line of what it does, and its action. */
function WayPanel({ href, icon: Icon, title, body, cta }: WayPanelProps) {
  return (
    <Link
      href={href}
      className="group flex flex-1 gap-4 border bg-card p-5 transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Icon className="mt-0.5 size-6 shrink-0 text-primary" stroke={1.5} aria-hidden />
      <span className="min-w-0">
        <span className="block font-serif text-xl font-semibold leading-tight text-foreground">{title}</span>
        <span className="mt-1.5 block text-pretty text-sm leading-relaxed text-muted-foreground">{body}</span>
        <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-foreground group-hover:text-primary">
          {cta}
          <IconArrowRight className="size-4" aria-hidden />
        </span>
      </span>
    </Link>
  );
}

const STEPS = [
  { key: "add", icon: IconPencilPlus },
  { key: "cite", icon: IconBooks },
  { key: "review", icon: IconShieldCheck },
] as const;

/** What happens to a submission. Newcomers see it up front, everyone else at the end. */
export function ProcessSteps({ className }: { className?: string }) {
  const t = useTranslations("contributeHub.process");
  return (
    <section aria-labelledby="process-h" className={className}>
      <h2 id="process-h" className="font-serif text-2xl font-semibold text-foreground">
        {t("title")}
      </h2>
      <ol className="mt-5 grid gap-6 md:grid-cols-3 md:gap-8">
        {STEPS.map(({ key, icon: Icon }) => (
          <li key={key} className="flex gap-3">
            <Icon className="mt-0.5 size-5 shrink-0 text-primary" stroke={1.6} aria-hidden />
            <div>
              <p className="font-medium text-foreground">{t(`${key}.title`)}</p>
              <p className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground">{t(`${key}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface WaysInProps {
  quickStart: ContributionIntent[];
  typeCount: number;
  onSeeAll: () => void;
  /** `wide` leads the page for a newcomer; `rail` sits beside a regular's own work. */
  layout: "wide" | "rail";
}

/** The three ways to contribute. Adding something new is the teal band; the others follow it. */
export function WaysIn({ quickStart, typeCount, onSeeAll, layout }: WaysInProps) {
  const t = useTranslations("contributeHub");
  const tDataset = useTranslations("datasetContribute.hubCard");
  const wide = layout === "wide";

  return (
    <section
      aria-label={t("waysLabel")}
      className={cn("grid content-start gap-3", wide ? "xl:grid-cols-5" : "md:grid-cols-2 xl:grid-cols-1")}
    >
      <div
        className={cn(
          "flex flex-col bg-hero-to text-hero-foreground",
          wide ? "p-6 md:p-8 xl:col-span-3" : "p-6 md:row-span-2 xl:row-span-1",
        )}
      >
        <IconPencilPlus className="size-8" stroke={1.4} aria-hidden />
        <h2 className={cn("mt-4 font-serif font-semibold leading-tight", wide ? "text-3xl md:text-4xl" : "text-2xl")}>
          {t("addNew")}
        </h2>
        <p className="mt-2 max-w-md text-pretty leading-relaxed text-hero-foreground/85">{t("ways.addBody")}</p>

        {quickStart.length > 0 ? (
          <>
            <p className="mt-6 text-sm text-hero-foreground/80">{t("ways.quickLabel")}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {quickStart.map((intent) => {
                const Icon = iconFor(intent.key);
                return (
                  <li key={intent.key}>
                    <Link
                      href={intent.route}
                      className="inline-flex h-11 items-center gap-2 border border-hero-foreground/35 px-3.5 text-sm font-medium transition-colors hover:border-hero-foreground hover:bg-hero-foreground hover:text-hero-to focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hero-foreground"
                    >
                      <Icon className="size-4" aria-hidden />
                      {intent.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        <a
          href="#add-new"
          onClick={onSeeAll}
          className="group mt-auto inline-flex min-h-11 items-center gap-1.5 self-start pt-4 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hero-foreground"
        >
          {t("ways.allTypes", { count: typeCount })}
          <IconArrowDown className="size-4" aria-hidden />
        </a>
      </div>

      <div className={cn("flex flex-col gap-3", wide ? "xl:col-span-2" : "md:row-span-2 xl:row-span-1")}>
        <WayPanel
          href="/contribute/improve"
          icon={IconPencil}
          title={t("updateExisting")}
          body={t("ways.updateBody")}
          cta={t("ways.updateCta")}
        />
        <WayPanel
          href="/contribute/dataset"
          icon={IconFileUpload}
          title={tDataset("title")}
          body={tDataset("description")}
          cta={t("ways.datasetCta")}
        />
      </div>
    </section>
  );
}
