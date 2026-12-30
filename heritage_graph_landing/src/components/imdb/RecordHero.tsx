"use client";

import Link from "next/link";
import { RecordNarrative } from "@/components/RecordNarrative";
import { Archive, BookMarked, CalendarDays, Headphones, ImagePlus, Images, Landmark, MapPin } from "lucide-react";

import { HolderLink } from "@/components/imdb/HolderLink";
import { Poster } from "@/components/imdb/Poster";
import { OlderVersionNotice, VersionHistory, versionHref } from "@/components/imdb/RecordVersion";
import { ShareCite } from "@/components/imdb/ShareCite";
import { APP_URL } from "@/lib/config";
import { STORY_CATEGORIES, type HeritageRecord, type RecordVersion } from "@/lib/heritage-record";
import type { PageLayout } from "@/lib/page-layout";
import { leadSentence } from "@/lib/lead-sentence";
import { distanceMessage, whereLabel, yearsAgoMessage } from "@/lib/record-insights";
import { useLayoutText } from "@/lib/use-layout-text";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

interface RecordHeroProps {
  record: HeritageRecord;
  layout: PageLayout;
  /** Every published version, newest first, for the history list. */
  versions?: RecordVersion[];
}

/** The curator app's story player, started for one published record. */
export function listenHref(ref: string): string {
  return `${APP_URL}/stories?tell=${encodeURIComponent(ref)}`;
}

/** The curator app's form for proposing photographs of a published record. */
export function addPhotoHref(ref: string): string {
  return `${APP_URL}/contribute/photos?record=${encodeURIComponent(ref)}`;
}

interface Fact {
  icon: typeof CalendarDays;
  /** An English layout label (translated on render) or record data. */
  label: string;
  value: React.ReactNode;
  note?: string;
}

/**
 * The record at a glance: the photograph beside its label, as a museum hangs
 * an object beside its card. The card carries every fact the record holds,
 * each with what it means ("1806" and "220 years ago"; "Tansen" and how far
 * that is from Kathmandu), so a record with one line of description still
 * answers what, when, where and on whose word in the first screen.
 */
export function RecordHero({ record, layout, versions = [] }: RecordHeroProps) {
  const t = useT("record.hero");
  const lt = useLayoutText();
  const tr = useT();
  const note = (m: ReturnType<typeof distanceMessage>) => (m ? tr(m.key, m.values) : undefined);
  const lead = record.media[0];
  const hasImage = Boolean(lead?.thumbSrc || lead?.mediumSrc || lead?.src);
  const photos = record.media.filter((m) => m.kind === "image").length;
  const where = whereLabel(record);
  const periodLabel = layout.facts.find((f) => f.value === record.period)?.label ?? "Date";
  const version = record.version;
  // Photos are proposed against the record as it is now, never against an old version.
  const canAddPhoto = Boolean(record.ref) && (!version || version.isLatest);
  const withdrawn = record.withdrawnMedia;
  const sentence = leadSentence(record, tr.locale);

  const item = record.item;
  // Without a photograph, the panel of an item or guthi says something the title does not:
  // the shelf label where there is a number, else its kind with keeper, date or place.
  const catalogued = Boolean(item) || record.category === "guthis";
  const tile = item?.reference
    ? { heading: item.reference, detail: item.keeper || record.period || undefined }
    : catalogued
      ? {
          heading: record.type || record.name,
          // A date quoted at length from the source belongs in the facts, not on the panel.
          detail: [item?.keeper, record.period.length <= 40 ? record.period : "", item ? "" : where].filter(Boolean).join(" · ") || undefined,
        }
      : undefined;

  const facts: Fact[] = [];
  if (record.period) {
    // The normalised date, with the source's own wording beside it.
    const written = !item?.dateText
      ? undefined
      : item.date && item.dateText !== item.date
        ? t("asWritten", { text: item.dateText })
        : item.date
          ? undefined
          : t("sourceWords");
    facts.push({
      icon: CalendarDays,
      label: periodLabel,
      value: record.period,
      note: written ?? note(yearsAgoMessage(record.period)),
    });
  }
  if (item?.keeper) {
    facts.push({ icon: Archive, label: t("keeper"), value: item.keeper, note: item.reference || undefined });
  }
  if (where || record.coordinates) {
    facts.push({
      icon: MapPin,
      label: "Where",
      value: where || t("placeNotRecorded"),
      note: note(distanceMessage(record.coordinates, record.name)),
    });
  }
  facts.push({
    icon: Landmark,
    label: "Kind",
    value: record.type || record.ontology?.classLabel,
    note: record.ontology && record.type !== record.ontology.classLabel ? record.ontology.classLabel : undefined,
  });
  {
    const live = record.citations.filter((c) => !c.removed);
    const removed = record.citations.length - live.length;
    const names = [...new Set(live.map((c) => c.name).filter(Boolean))];
    const label =
      record.citations.length === 0
        ? t("noSource")
        : live.length === 0
          ? t("sourceRemoved")
          : names.join(", ") || t("cited");
    const sourceNote =
      removed > 0 && live.length > 0
        ? t("removedSources", { count: removed })
        : record.wikidataId
          ? t("item", { id: record.wikidataId })
          : undefined;
    // Always shown, and always a way to the full trail: provenance is never tucked away.
    facts.push({
      icon: BookMarked,
      label: "Source",
      value: (
        <a href="#sources" className="underline-offset-4 hover:underline">
          {label}
        </a>
      ),
      note: sourceNote,
    });
  }

  // A long title (a Sanskrit compound, a book's full title) steps down so it does not fill the screen.
  const longName = record.name.length > 60;

  return (
    <header className="bg-hero text-hero-foreground">
      <div className="mx-auto max-w-7xl px-5 pt-6 pb-10 md:px-8 md:pb-12">
        {version && !version.isLatest && <OlderVersionNotice slug={record.slug} version={version} />}
        <nav aria-label={t("breadcrumb")} className="mb-6 text-sm opacity-80">
          <ol className="flex flex-wrap gap-x-2">
            {layout.breadcrumb.map((b, i) => (
              <li key={b.label} className="flex min-w-0 gap-2 [overflow-wrap:anywhere]">
                {i > 0 && <span aria-hidden>/</span>}
                {b.href ? (
                  <Link href={b.href} className="underline-offset-4 hover:underline">
                    {lt(b.label)}
                  </Link>
                ) : (
                  <span aria-current="page">{b.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
          {/* The photograph, whole: never cropped, framed in the hero's own dark. */}
          <figure className="order-2 m-0 lg:order-1">
            {hasImage ? (
              <Poster
                name={record.name}
                image={lead}
                size="medium"
                priority
                fit="contain"
                className="aspect-[4/3] max-h-[34rem] w-full bg-black/25"
              />
            ) : (
              <Poster
                name={record.name}
                category={record.category}
                tile={tile}
                className={cn("w-full", catalogued ? "aspect-[4/3] sm:aspect-[2/1]" : "aspect-[4/3]")}
              />
            )}
            {/* A catalogued item usually has none; asking for one there would read as a fault. */}
            {!hasImage && canAddPhoto && !item && (
              <figcaption className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm opacity-85">
                <span>{t("noPhoto")}</span>
                <a
                  href={addPhotoHref(record.ref!)}
                  className="inline-flex items-center gap-1.5 underline underline-offset-4"
                >
                  <ImagePlus className="size-4" aria-hidden />
                  {t("addPhoto")}
                </a>
              </figcaption>
            )}
            {canAddPhoto && STORY_CATEGORIES.has(record.category) && (
              <p className="mt-2 text-sm">
                <a href={listenHref(record.ref!)} className="inline-flex items-center gap-1.5 underline underline-offset-4">
                  <Headphones className="size-4" aria-hidden />
                  {t("listen")}
                </a>
              </p>
            )}
            {withdrawn.length > 0 && (
              <p role="note" className="mt-2 text-xs opacity-75">
                {t("withdrawn", {
                  count: withdrawn.length,
                  reason: [...new Set(withdrawn.map((w) => w.reason).filter(Boolean))].join("; ") || t("noReason"),
                })}
              </p>
            )}
            {hasImage && (
              <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs opacity-75">
                <span>
                  {lead.credit} ·{" "}
                  {lead.sourceUrl ? (
                    <a href={lead.sourceUrl} rel="noopener noreferrer" className="underline underline-offset-2">
                      {lead.licence}
                    </a>
                  ) : (
                    lead.licence
                  )}
                </span>
                {photos > 1 && (
                  <a href="#gallery" className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline">
                    <Images className="size-3.5" aria-hidden />
                    {t("photographs", { count: photos })}
                  </a>
                )}
              </figcaption>
            )}
          </figure>

          <div className="order-1 flex min-w-0 flex-col gap-6 lg:order-2">
            <div className="space-y-3">
              <p className="label-caps flex items-center gap-2 opacity-80">
                <span className="size-2 bg-brand-gold" aria-hidden />
                {lt(layout.breadcrumb[1]?.label ?? record.category)} · {record.type}
              </p>
              <h1
                data-hg-anchor="record-title"
                className={cn(
                  "text-balance [overflow-wrap:anywhere]",
                  longName ? "text-3xl md:text-4xl" : "text-4xl md:text-5xl lg:text-[3.4rem] lg:leading-[1.05]",
                )}
              >
                {record.name}
              </h1>
              {record.nameNe && record.nameNe.trim() !== record.name.trim() && (
                <p className="font-serif text-xl opacity-85" lang="ne">
                  {record.nameNe}
                </p>
              )}
              {record.nameLocal && record.nameLocal.trim() !== record.name.trim() && (
                <p className="font-serif text-xl opacity-85" lang={record.nameLocalLang}>
                  {record.nameLocal}
                </p>
              )}
              {sentence && (
                <p data-testid="lead-sentence" className="max-w-[40ch] border-l-2 border-brand-gold pl-3 font-serif text-xl leading-snug md:text-2xl">
                  {sentence}
                </p>
              )}
              {/* A catalogue's notes run long; an item's are read under its entry. */}
              {!item && (
                <RecordNarrative narrative={record.narrative} part="lead" className="max-w-[46ch] font-sans text-lg leading-relaxed opacity-90" />
              )}
            </div>

            {/* Hairlines between the cells come from a 1px gap over a rule-coloured ground. */}
            <dl className="grid grid-cols-2 gap-px border border-current/20 bg-current/20 [&>div:last-child:nth-child(odd)]:col-span-2">
              {facts.map((f) => (
                <div key={f.label} className="flex flex-col gap-2 bg-hero p-3 sm:flex-row sm:gap-3 sm:p-4">
                  <f.icon className="mt-0.5 size-4 shrink-0 text-brand-gold" aria-hidden />
                  <div className="min-w-0">
                    <dt className="label-caps opacity-70">{lt(f.label)}</dt>
                    <dd className="mt-1 font-serif text-lg leading-tight break-words sm:text-xl">{f.value}</dd>
                    {f.note && <dd className="mt-1 text-sm opacity-75">{f.note}</dd>}
                  </div>
                </div>
              ))}
            </dl>

            {item?.recordUrl && <HolderLink href={item.recordUrl} />}

            {record.themes.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={t("traditions")}>
                {record.themes.map((theme) => (
                  <li key={`${theme.kind}-${theme.label}`} className="border border-current/40 px-3 py-1 text-sm">
                    {theme.slug ? (
                      <Link href={`/heritage/${theme.slug}`} className="underline-offset-4 hover:underline">
                        {theme.label}
                      </Link>
                    ) : (
                      theme.label
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="space-y-3">
              <ShareCite
                title={record.name}
                slug={record.slug}
                identifier={record.wikidataId ?? record.slug}
                updatedAt={version?.publishedAt ?? record.updatedAt}
                version={version?.number}
                citePath={version ? versionHref(record.slug, version.number) : undefined}
                basedOn={[...new Set(record.citations.filter((c) => !c.removed).map((c) => c.name).filter(Boolean))]}
                sourceRemoved={record.citations.some((c) => c.removed)}
                licence={record.licence}
              />
              {version && <VersionHistory slug={record.slug} shown={version} versions={versions} />}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
