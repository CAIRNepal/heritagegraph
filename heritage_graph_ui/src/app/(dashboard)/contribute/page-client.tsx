"use client";

/**
 * Contribute hub: one page, three ways in.
 * A visitor with no ontology knowledge decides "new or already here?", then picks a
 * type by its everyday name. Every type is listed with its own icon; nothing hides in
 * a carousel. Icons are Tabler, the same set the Heritage Museum uses for these types.
 */

import { useMemo, useState, type ComponentType } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  IconAlertCircle,
  IconArrowDown,
  IconArrowRight,
  IconArrowsShuffle,
  IconBooks,
  IconBox,
  IconBuildingArch,
  IconBuildingMonument,
  IconCalendar,
  IconCalendarEvent,
  IconCandle,
  IconCrown,
  IconCrownOff,
  IconDatabase,
  IconFileUpload,
  IconFlame,
  IconFlower,
  IconFolders,
  IconGitMerge,
  IconHammer,
  IconHistory,
  IconHomeHeart,
  IconInbox,
  IconLink,
  IconMapPin,
  IconPalette,
  IconPencil,
  IconPencilPlus,
  IconPray,
  IconQuote,
  IconSearch,
  IconSeeding,
  IconShieldCheck,
  IconTransfer,
  IconUser,
  IconUserCheck,
  IconUsers,
  IconUsersGroup,
  IconX,
  type IconProps,
  IconArchive,
  IconBook,
  IconFileText,
} from "@tabler/icons-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import type { ContributeHubIntentRow } from "@/lib/ontology/types";
import { plainContributeClassLabel } from "@/lib/ontology/contribute-plain-copy";
import { cn } from "@/lib/utils";

type Journey = "places" | "people" | "events" | "sources";
type TablerIcon = ComponentType<IconProps>;

interface ContributionIntent {
  key: string;
  label: string;
  description: string;
  shortDescription: string;
  route: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  journey: Journey;
}

const JOURNEYS: Journey[] = ["places", "people", "events", "sources"];

const journeyByRegistryKey: Record<string, Journey> = {
  entity: "places",
  structure: "places",
  iconography: "places",
  monument: "places",
  object: "places",
  manuscript: "sources",
  document: "sources",
  deity: "places",
  tradition: "places",
  location: "places",
  period: "places",
  calendar: "places",
  syncretism: "places",
  person: "people",
  guthi: "people",
  caste_group: "people",
  entity_proposal: "people",
  ritual: "events",
  festival: "events",
  event: "events",
  production: "events",
  consecration: "events",
  enshrinement: "events",
  transfer_of_custody: "events",
  kumari_tenure: "events",
  kumari_selection: "events",
  kumari_retirement: "events",
  source: "sources",
  data_source: "sources",
  assertion: "sources",
};

/** One drawn glyph per record type; unknown types fall back to a neutral box. */
const ICON_BY_REGISTRY_KEY: Record<string, TablerIcon> = {
  entity: IconBox,
  structure: IconBuildingArch,
  iconography: IconPalette,
  monument: IconBuildingMonument,
  object: IconArchive,
  manuscript: IconBook,
  document: IconFileText,
  deity: IconFlower,
  tradition: IconSeeding,
  location: IconMapPin,
  period: IconHistory,
  calendar: IconCalendar,
  syncretism: IconArrowsShuffle,
  person: IconUser,
  guthi: IconUsers,
  caste_group: IconUsersGroup,
  entity_proposal: IconGitMerge,
  ritual: IconCandle,
  festival: IconFlame,
  event: IconCalendarEvent,
  production: IconHammer,
  consecration: IconPray,
  enshrinement: IconHomeHeart,
  transfer_of_custody: IconTransfer,
  kumari_tenure: IconCrown,
  kumari_selection: IconUserCheck,
  kumari_retirement: IconCrownOff,
  source: IconBooks,
  data_source: IconDatabase,
  assertion: IconQuote,
};

/** Shown under "Other ways to help", not as a record type. */
const TASK_KEYS = new Set(["entity_proposal"]);
/** "Something else" belongs at the end of its group, after every specific type. */
const CATCH_ALL_KEYS = new Set(["entity"]);

function iconFor(key: string): TablerIcon {
  return ICON_BY_REGISTRY_KEY[key] ?? IconBox;
}

function journeyFromIntent(key: string, categoryKey: string): Journey {
  const mapped = journeyByRegistryKey[key];
  if (mapped) return mapped;
  if (categoryKey === "events" || categoryKey === "kumari") return "events";
  if (categoryKey === "social") return "people";
  if (categoryKey === "provenance") return "sources";
  return "places";
}

function titleCaseKey(key: string): string {
  return key
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function buildIntents(
  hubIntents: readonly ContributeHubIntentRow[],
  classLabelByKey: Map<string, string>,
): ContributionIntent[] {
  return hubIntents.map((row) => ({
    key: row.registryKey,
    label: plainContributeClassLabel(
      row.registryKey,
      classLabelByKey.get(row.registryKey) || titleCaseKey(row.registryKey),
    ),
    description: row.description,
    shortDescription: row.shortDescription,
    route: row.route,
    difficulty: row.difficulty,
    journey: journeyFromIntent(row.registryKey, row.hubCategory),
  }));
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface WayPanelProps {
  href: string;
  icon: TablerIcon;
  title: string;
  body: string;
  cta: string;
}

/** A secondary way in: icon, serif title, one line of what it does, and its action. */
function WayPanel({ href, icon: Icon, title, body, cta }: WayPanelProps) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex flex-col gap-3 border bg-card p-6 transition-colors hover:border-foreground",
        FOCUS,
      )}
    >
      <Icon className="size-7 text-primary" stroke={1.5} aria-hidden />
      <h2 className="font-serif text-2xl leading-tight text-foreground">{title}</h2>
      <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{body}</p>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-2 text-sm font-medium text-foreground">
        {cta}
        <IconArrowRight
          className="size-4 transition-transform motion-safe:group-hover:translate-x-1"
          aria-hidden
        />
      </span>
    </Link>
  );
}

interface TypeTileProps {
  intent: ContributionIntent;
}

/** A record type, with its glyph, everyday name and what it covers. */
function TypeTile({ intent }: TypeTileProps) {
  const Icon = iconFor(intent.key);
  return (
    <li>
      <Link
        href={intent.route}
        className={cn(
          "group flex h-full items-start gap-3.5 border bg-card p-4 transition-colors hover:border-foreground",
          FOCUS,
        )}
      >
        <span className="flex size-10 shrink-0 items-center justify-center border border-primary/25 text-primary transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">
          <Icon className="size-5" stroke={1.6} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{intent.label}</span>
            <IconArrowRight
              className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:-translate-x-1 motion-safe:group-hover:translate-x-0"
              aria-hidden
            />
          </span>
          {intent.shortDescription ? (
            <span className="mt-0.5 block text-pretty text-sm leading-snug text-muted-foreground">
              {intent.shortDescription}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function TypeGrid({ items }: { items: ContributionIntent[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((intent) => (
        <TypeTile key={intent.key} intent={intent} />
      ))}
    </ul>
  );
}

export default function ContributeDashboard() {
  const t = useTranslations("contributeHub");
  const tAgent = useTranslations("datasetContribute.hubCard");
  const { registry, reload, degradedReason } = useOntology();
  const hub = registry.contribute_hub ?? { hubCategories: [], intents: [], quickStart: [] };

  const classLabelByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const [k, cls] of Object.entries(registry.classes)) m.set(k, cls.label);
    return m;
  }, [registry.classes]);

  const intents = useMemo(
    () => buildIntents(hub.intents, classLabelByKey),
    [hub.intents, classLabelByKey],
  );

  const [search, setSearch] = useState("");
  const [showSpecialist, setShowSpecialist] = useState(false);
  const query = search.trim().toLowerCase();

  const quickStart = useMemo(() => {
    const byKey = new Map(intents.map((i) => [i.key, i]));
    return hub.quickStart
      .map((k) => byKey.get(k))
      .filter((i): i is ContributionIntent => !!i && !TASK_KEYS.has(i.key) && !CATCH_ALL_KEYS.has(i.key))
      .slice(0, 4);
  }, [intents, hub.quickStart]);

  // Within a group the curated quick-start types come first and the catch-all comes last;
  // the rest keep registry order. Task-like intents (marking duplicates) live under
  // "Other ways to help" instead of the type list, though search still finds them.
  const groups = useMemo(() => {
    const preferred = new Set(hub.quickStart);
    const rank = (i: ContributionIntent) =>
      CATCH_ALL_KEYS.has(i.key) ? 2 : preferred.has(i.key) ? 0 : 1;
    return JOURNEYS.map((journey) => {
      const visible = intents.filter(
        (i) =>
          i.journey === journey &&
          !TASK_KEYS.has(i.key) &&
          (showSpecialist || i.difficulty !== "advanced"),
      );
      const items = [...visible].sort((a, b) => rank(a) - rank(b));
      return { journey, items };
    }).filter((g) => g.items.length > 0);
  }, [intents, hub.quickStart, showSpecialist]);

  const specialistCount = useMemo(
    () => intents.filter((i) => i.difficulty === "advanced").length,
    [intents],
  );

  const matches = useMemo(() => {
    if (!query) return [];
    return intents.filter(
      (i) =>
        i.label.toLowerCase().includes(query) ||
        i.shortDescription.toLowerCase().includes(query) ||
        i.description.toLowerCase().includes(query) ||
        i.key.toLowerCase().includes(query),
    );
  }, [query, intents]);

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

  const processSteps = [
    { key: "add", icon: IconPencilPlus },
    { key: "cite", icon: IconBooks },
    { key: "review", icon: IconShieldCheck },
  ] as const;

  const otherTasks = [
    { key: "connect", href: "/contribute/relationship-proposal", icon: IconLink },
    { key: "duplicate", href: "/contribute/entity-proposal", icon: IconGitMerge },
    { key: "project", href: "/contribute/projects", icon: IconFolders },
  ] as const;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-14 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-2">
        <div className="max-w-2xl">
          <h1 className="text-balance font-serif text-4xl leading-tight tracking-tight text-foreground md:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
            {t("intro")}
          </p>
        </div>
        <Button asChild variant="outline" className="h-11 gap-2 px-4">
          <Link href="/contribute/my-contributions">
            <IconInbox className="size-4" aria-hidden />
            {t("quick.mySubmissions")}
          </Link>
        </Button>
      </header>

      <section aria-label={t("waysLabel")} className="grid gap-3 lg:grid-cols-5 lg:grid-rows-2">
        <div className="flex flex-col bg-hero-to p-6 text-hero-foreground md:p-8 lg:col-span-3 lg:row-span-2">
          <IconPencilPlus className="size-9" stroke={1.4} aria-hidden />
          <h2 className="mt-5 font-serif text-3xl leading-tight md:text-4xl">{t("addNew")}</h2>
          <p className="mt-2 max-w-md text-pretty leading-relaxed text-hero-foreground/85">
            {t("ways.addBody")}
          </p>

          {quickStart.length > 0 ? (
            <div className="mt-8">
              <p className="text-sm text-hero-foreground/80">{t("ways.quickLabel")}</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {quickStart.map((intent) => {
                  const Icon = iconFor(intent.key);
                  return (
                    <li key={intent.key}>
                      <Link
                        href={intent.route}
                        className="inline-flex h-11 items-center gap-2 border border-hero-foreground/35 px-4 text-sm font-medium transition-colors hover:border-hero-foreground hover:bg-hero-foreground hover:text-hero-to focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hero-foreground"
                      >
                        <Icon className="size-4" aria-hidden />
                        {intent.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <a
            href="#add-new"
            className="group mt-auto inline-flex items-center gap-1.5 self-start pt-8 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hero-foreground"
          >
            {t("ways.allTypes", { count: intents.filter((i) => !TASK_KEYS.has(i.key)).length })}
            <IconArrowDown
              className="size-4 transition-transform motion-safe:group-hover:translate-y-0.5"
              aria-hidden
            />
          </a>
        </div>

        <div className="lg:col-span-2">
          <WayPanel
            href="/contribute/improve"
            icon={IconPencil}
            title={t("updateExisting")}
            body={t("ways.updateBody")}
            cta={t("ways.updateCta")}
          />
        </div>
        <div className="lg:col-span-2">
          <WayPanel
            href="/contribute/dataset"
            icon={IconFileUpload}
            title={tAgent("title")}
            body={tAgent("description")}
            cta={t("ways.datasetCta")}
          />
        </div>
      </section>

      <section aria-labelledby="process-h" className="border-y py-8">
        <h2 id="process-h" className="font-serif text-xl text-foreground">
          {t("process.title")}
        </h2>
        <ol className="mt-5 grid gap-6 md:grid-cols-3 md:gap-8">
          {processSteps.map(({ key, icon: Icon }) => (
            <li key={key} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-primary" stroke={1.6} aria-hidden />
              <div>
                <p className="font-medium text-foreground">{t(`process.${key}.title`)}</p>
                <p className="mt-1 text-pretty text-sm leading-relaxed text-muted-foreground">
                  {t(`process.${key}.body`)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="add-new" aria-labelledby="add-new-h" className="scroll-mt-24 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="max-w-xl">
            <h2 id="add-new-h" className="font-serif text-3xl leading-tight text-foreground">
              {t("whatAreYouAdding")}
            </h2>
            <p className="mt-2 text-pretty text-muted-foreground">{t("typesIntro")}</p>
          </div>
          <div className="relative w-full sm:w-96">
            <IconSearch
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              aria-label={t("searchTypesPlaceholder")}
              placeholder={t("searchTypesPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 pl-9 pr-11"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={t("clearSearch")}
                className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                <IconX className="size-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>

        {query ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {t("matches", { count: matches.length, query: search.trim() })}
            </p>
            {matches.length > 0 ? (
              <TypeGrid items={matches} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 border bg-card p-6">
                <p className="text-sm text-muted-foreground">{t("noMatch")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => setSearch("")}>
                    {t("clearSearch")}
                  </Button>
                  <Button asChild>
                    <Link href="/contribute/improve">{t("searchExisting")}</Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-10">
            {groups.map(({ journey, items }) => (
              <section key={journey} aria-labelledby={`journey-${journey}`} className="space-y-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-2">
                  <h3 id={`journey-${journey}`} className="text-lg font-semibold text-foreground">
                    {t(`journeys.${journey}.label`)}
                  </h3>
                  <p className="text-sm text-muted-foreground">{t(`journeys.${journey}.hint`)}</p>
                  <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                    {t("typeCount", { count: items.length })}
                  </span>
                </div>
                <TypeGrid items={items} />
              </section>
            ))}
            {specialistCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                aria-expanded={showSpecialist}
                onClick={() => setShowSpecialist((v) => !v)}
              >
                {showSpecialist
                  ? t("hideSpecialist")
                  : t("showSpecialist", { count: specialistCount })}
              </Button>
            ) : null}
          </div>
        )}
      </section>

      <nav aria-labelledby="other-h" className="space-y-4">
        <h2 id="other-h" className="font-serif text-2xl text-foreground">
          {t("otherTitle")}
        </h2>
        <ul className="grid gap-2 md:grid-cols-3">
          {otherTasks.map(({ key, href, icon: Icon }) => (
            <li key={key}>
              <Link
                href={href}
                className={cn(
                  "group flex h-full items-start gap-3 border bg-card p-4 transition-colors hover:border-foreground",
                  FOCUS,
                )}
              >
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" stroke={1.6} aria-hidden />
                <span>
                  <span className="block font-medium text-foreground">{t(`quick.${key}`)}</span>
                  <span className="mt-0.5 block text-pretty text-sm text-muted-foreground">
                    {t(`otherBodies.${key}`)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
