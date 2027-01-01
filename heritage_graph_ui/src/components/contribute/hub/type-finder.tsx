"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { IconArrowRight, IconChevronDown, IconCornerDownLeft, IconSearch, IconX } from "@tabler/icons-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  CATCH_ALL_KEYS,
  JOURNEYS,
  TASK_KEYS,
  iconFor,
  searchIntents,
  type ContributionIntent,
  type Journey,
} from "./type-catalog";

interface TypeTileProps {
  intent: ContributionIntent;
  /** This is where Enter goes from the search box. */
  enterTarget?: boolean;
}

/** A record type, with its glyph, everyday name and what it covers. */
function TypeTile({ intent, enterTarget = false }: TypeTileProps) {
  const Icon = iconFor(intent.key);
  const Cue = enterTarget ? IconCornerDownLeft : IconArrowRight;
  return (
    <li>
      <Link
        href={intent.route}
        data-type-link
        className={cn(
          "group flex h-full items-start gap-3.5 border bg-card p-3.5 transition-colors hover:border-foreground",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          enterTarget && "border-foreground",
        )}
      >
        <span className="flex size-10 shrink-0 items-center justify-center border border-primary/25 text-primary transition-colors group-hover:border-primary-fill group-hover:bg-primary-fill group-hover:text-primary-fill-foreground">
          <Icon className="size-5" stroke={1.6} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{intent.label}</span>
            <Cue
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100",
                !enterTarget && "opacity-0",
              )}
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

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2";

/** Typing, or a dialog, owns the keyboard: leave "/" alone there. */
function keyboardIsBusy(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return (
    !!el?.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=alertdialog]") ||
    document.querySelector("[role=dialog], [role=alertdialog]") !== null
  );
}

interface TypeFinderProps {
  intents: ContributionIntent[];
  preferredKeys: readonly string[];
  /** Groups whose specialist types are showing; owned by the page so "See all" can open every one. */
  expanded: ReadonlySet<Journey>;
  onToggle: (journey: Journey) => void;
}

export function TypeFinder({ intents, preferredKeys, expanded, onToggle }: TypeFinderProps) {
  const t = useTranslations("contributeHub");
  const router = useRouter();
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const query = search.trim();

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (keyboardIsBusy(e.target)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Within a group the curated quick-start types come first, then the rest in registry
  // order, then the catch-all, then the specialist types behind their own button.
  // Marking duplicates is a task, not a type; search still finds it.
  const groups = useMemo(() => {
    const preferred = new Set(preferredKeys);
    const rank = (i: ContributionIntent) => (CATCH_ALL_KEYS.has(i.key) ? 2 : preferred.has(i.key) ? 0 : 1);
    return JOURNEYS.map((journey) => {
      const all = intents.filter((i) => i.journey === journey && !TASK_KEYS.has(i.key));
      return {
        journey,
        everyday: all.filter((i) => i.difficulty !== "advanced").sort((a, b) => rank(a) - rank(b)),
        specialist: all.filter((i) => i.difficulty === "advanced"),
      };
    }).filter((g) => g.everyday.length + g.specialist.length > 0);
  }, [intents, preferredKeys]);

  const matches = useMemo(() => searchIntents(intents, query), [intents, query]);

  const openFirst = (e: FormEvent) => {
    e.preventDefault();
    if (matches[0]) router.push(matches[0].route);
  };

  const resultLinks = () =>
    Array.from(resultsRef.current?.querySelectorAll<HTMLAnchorElement>("[data-type-link]") ?? []);

  const onInputKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" && query) {
      e.preventDefault();
      resultLinks()[0]?.focus();
    } else if (e.key === "Escape" && search) {
      e.preventDefault();
      setSearch("");
    }
  };

  const onResultKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = resultLinks();
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (at < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && at === 0) inputRef.current?.focus();
    else links[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  };

  return (
    <section id="add-new" aria-labelledby="add-new-h" className="scroll-mt-24 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="max-w-xl">
          <h2
            id="add-new-h"
            className="font-serif text-3xl font-semibold leading-tight text-foreground"
          >
            {t("whatAreYouAdding")}
          </h2>
          <p className="mt-2 text-pretty text-muted-foreground">{t("typesIntro")}</p>
        </div>
        <form role="search" onSubmit={openFirst} className="relative w-full sm:w-96">
          <IconSearch
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={inputRef}
            type="search"
            autoComplete="off"
            aria-label={t("searchTypesPlaceholder")}
            aria-keyshortcuts="/"
            placeholder={t("searchTypesPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={onInputKey}
            className="h-11 pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden"
          />
          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                inputRef.current?.focus();
              }}
              aria-label={t("clearSearch")}
              className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <IconX className="size-4" aria-hidden />
            </button>
          ) : (
            <kbd
              aria-hidden
              className="pointer-events-none absolute right-3 top-1/2 hidden size-6 -translate-y-1/2 items-center justify-center border bg-muted font-mono text-xs text-muted-foreground lg:flex"
            >
              /
            </kbd>
          )}
        </form>
      </div>

      {/* The find-a-record page links here as #browse-types. */}
      <div id="browse-types" ref={resultsRef} className="scroll-mt-24">
        {query ? (
          <div className="space-y-4" onKeyDown={onResultKey}>
            <p className="text-sm text-muted-foreground" role="status">
              {t("matches", { count: matches.length, query })}
              {matches[0] ? ` ${t("enterOpens", { type: matches[0].label })}` : null}
            </p>
            {matches.length > 0 ? (
              <ul className={GRID}>
                {matches.map((intent, i) => (
                  <TypeTile key={intent.key} intent={intent} enterTarget={i === 0} />
                ))}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 border bg-card p-6">
                <p className="text-sm text-muted-foreground">{t("noMatch")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setSearch("")}>
                    {t("clearSearch")}
                  </Button>
                  <Button asChild className="h-11 sm:h-9">
                    <Link href="/contribute/improve">{t("searchExisting")}</Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y border-y">
            {groups.map(({ journey, everyday, specialist }) => {
              const open = expanded.has(journey);
              const shown = open ? [...everyday, ...specialist] : everyday;
              return (
                <section
                  key={journey}
                  aria-labelledby={`journey-${journey}`}
                  className="grid gap-x-8 gap-y-4 py-7 xl:grid-cols-[12rem_minmax(0,1fr)]"
                >
                  <div>
                    <h3 id={`journey-${journey}`} className="text-lg font-semibold text-foreground">
                      {t(`journeys.${journey}.label`)}
                    </h3>
                    <p className="text-sm text-muted-foreground">{t(`journeys.${journey}.hint`)}</p>
                  </div>
                  <div className="space-y-3">
                    <ul className={GRID}>
                      {shown.map((intent) => (
                        <TypeTile key={intent.key} intent={intent} />
                      ))}
                    </ul>
                    {specialist.length > 0 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        aria-expanded={open}
                        onClick={() => onToggle(journey)}
                        className="h-11 gap-2 px-3 text-foreground sm:h-9"
                      >
                        <IconChevronDown
                          className={cn("size-4 transition-transform", open && "rotate-180")}
                          aria-hidden
                        />
                        {open
                          ? t("hideSpecialist", { count: specialist.length })
                          : t("showSpecialist", { count: specialist.length })}
                      </Button>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
