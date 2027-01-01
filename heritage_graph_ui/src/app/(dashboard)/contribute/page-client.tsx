"use client";

/**
 * Contribute hub. Someone coming back sees their own work first: what a reviewer
 * sent back, unsent drafts, what is in review and what went live. Someone new sees
 * the three ways in and what happens after submitting. Both then pick a record type
 * by its everyday name.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  IconAlertCircle,
  IconCalendarCheck,
  IconFolders,
  IconNotes,
  IconTools,
  IconGitMerge,
  IconInbox,
  IconLink,
  IconPencilPlus,
} from "@tabler/icons-react";

import {
  CATCH_ALL_KEYS,
  JOURNEYS,
  TASK_KEYS,
  buildIntents,
  type ContributionIntent,
  type Journey,
} from "@/components/contribute/hub/type-catalog";
import { TypeFinder } from "@/components/contribute/hub/type-finder";
import { useYourWork } from "@/components/contribute/hub/use-your-work";
import { ProcessSteps, WaysIn } from "@/components/contribute/hub/ways-in";
import { YourWork } from "@/components/contribute/hub/your-work";
import { Button } from "@/components/ui/button";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

const OTHER_TASKS = [
  { key: "connect", href: "/contribute/relationship-proposal", icon: IconLink },
  { key: "duplicate", href: "/contribute/entity-proposal", icon: IconGitMerge },
  { key: "project", href: "/contribute/projects", icon: IconFolders },
  { key: "fieldKit", href: "/contribute/field-kit", icon: IconTools },
  { key: "fieldNotes", href: "/contribute/field-notes", icon: IconNotes },
  { key: "sightings", href: "/contribute/sightings", icon: IconCalendarCheck },
] as const;

export default function ContributeDashboard() {
  const t = useTranslations("contributeHub");
  const { registry, reload, degradedReason } = useOntology();
  const hub = registry.contribute_hub ?? { hubCategories: [], intents: [], quickStart: [] };
  const work = useYourWork();
  const [expanded, setExpanded] = useState<ReadonlySet<Journey>>(new Set());

  const intents = useMemo(
    () => buildIntents(hub.intents, new Map(Object.entries(registry.classes).map(([k, cls]) => [k, cls.label]))),
    [hub.intents, registry.classes],
  );

  const quickStart = useMemo(() => {
    const byKey = new Map(intents.map((i) => [i.key, i]));
    return hub.quickStart
      .map((k) => byKey.get(k))
      .filter((i): i is ContributionIntent => !!i && !TASK_KEYS.has(i.key) && !CATCH_ALL_KEYS.has(i.key))
      .slice(0, 4);
  }, [intents, hub.quickStart]);

  if (intents.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <div role="alert" className="flex gap-4 border border-warning/40 bg-warning-soft p-6">
          <IconAlertCircle className="size-6 shrink-0 text-warning-on-soft" aria-hidden />
          <div className="space-y-3">
            <h1 className="font-serif text-xl text-foreground">{t("loadError.title")}</h1>
            <p className="text-sm text-muted-foreground">
              {degradedReason === "unauthenticated" ? t("loadError.bodySignedOut") : t("loadError.body")}
            </p>
            <Button type="button" size="sm" onClick={() => void reload()}>
              {t("loadError.retry")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const toggle = (journey: Journey) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(journey)) next.add(journey);
      return next;
    });

  // Only a loaded, empty history proves someone is new.
  const firstRun = work.status === "ready" && work.summary?.total === 0 && work.localDrafts.length === 0;

  // With nothing of theirs to show, the ways in take the width instead of a side rail.
  const nothingToShow = work.status === "error" && !work.summary && work.localDrafts.length === 0;

  const waysIn = (
    <WaysIn
      layout={firstRun || nothingToShow ? "wide" : "rail"}
      quickStart={quickStart}
      typeCount={intents.filter((i) => !TASK_KEYS.has(i.key)).length}
      onSeeAll={() => setExpanded(new Set(JOURNEYS))}
    />
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-12 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-2">
        <div className="max-w-2xl">
          <h1 className="text-balance font-serif text-4xl font-semibold leading-tight tracking-tight text-foreground md:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-pretty leading-relaxed text-muted-foreground md:text-lg">
            {t(firstRun ? "introNew" : "intro")}
          </p>
        </div>
        {firstRun ? null : (
          <div className="flex flex-wrap gap-2">
            <Button asChild className={cn(archivalPrimaryButton, "h-11 gap-2 px-4 xl:hidden")}>
              <a href="#add-new">
                <IconPencilPlus className="size-4" aria-hidden />
                {t("addNew")}
              </a>
            </Button>
            <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 gap-2 px-4")}>
              <Link href="/contribute/my-contributions">
                <IconInbox className="size-4" aria-hidden />
                {t("quick.mySubmissions")}
              </Link>
            </Button>
          </div>
        )}
      </header>

      {firstRun ? (
        <>
          {waysIn}
          <ProcessSteps />
        </>
      ) : (
        <div className={cn("grid gap-x-10 gap-y-12", !nothingToShow && "xl:grid-cols-[minmax(0,1fr)_22rem]")}>
          <YourWork work={work} intents={intents} />
          {waysIn}
        </div>
      )}

      <TypeFinder intents={intents} preferredKeys={hub.quickStart} expanded={expanded} onToggle={toggle} />

      <nav aria-labelledby="other-h" className="space-y-4">
        <h2 id="other-h" className="font-serif text-2xl font-semibold text-foreground">
          {t("otherTitle")}
        </h2>
        <ul className="grid gap-x-8 md:grid-cols-3">
          {OTHER_TASKS.map(({ key, href, icon: Icon }) => (
            <li key={key}>
              <Link
                href={href}
                className="group flex h-full items-start gap-3 border-t py-4 transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" stroke={1.6} aria-hidden />
                <span>
                  <span className="block font-medium text-foreground group-hover:text-primary">{t(`quick.${key}`)}</span>
                  <span className="mt-0.5 block text-pretty text-sm text-muted-foreground">
                    {t(`otherBodies.${key}`)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {firstRun ? null : <ProcessSteps className="border-t pt-8" />}
    </div>
  );
}
