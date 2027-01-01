/**
 * The record types a contributor can add: everyday name, glyph, group and the
 * words people actually search with. Icons are Tabler, the same set the
 * Heritage Museum uses for these types.
 */

import type { ComponentType } from "react";
import {
  IconArchive,
  IconBook,
  IconFileText,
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
  IconFlame,
  IconFlower,
  IconGitMerge,
  IconHammer,
  IconHistory,
  IconHomeHeart,
  IconMapPin,
  IconPalette,
  IconPray,
  IconQuote,
  IconSeeding,
  IconTransfer,
  IconUser,
  IconUserCheck,
  IconUsers,
  IconUsersGroup,
  type IconProps,
} from "@tabler/icons-react";

import { plainContributeClassLabel } from "@/lib/ontology/contribute-plain-copy";
import type { ContributeHubIntentRow } from "@/lib/ontology/types";

export type Journey = "places" | "people" | "events" | "sources";
export type TablerIcon = ComponentType<IconProps>;

export interface ContributionIntent {
  key: string;
  label: string;
  description: string;
  shortDescription: string;
  route: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  journey: Journey;
}

export const JOURNEYS: Journey[] = ["places", "people", "events", "sources"];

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
export const TASK_KEYS = new Set(["entity_proposal"]);
/** "Something else" belongs at the end of its group, after every specific type. */
export const CATCH_ALL_KEYS = new Set(["entity"]);

export function iconFor(key: string): TablerIcon {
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

export function buildIntents(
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

/** Types with a form of their own that the hub does not list, so a draft of one can still be resumed. */
const UNLISTED_ROUTES: Readonly<Record<string, string>> = {
  object: "/contribute/object",
  manuscript: "/contribute/manuscript",
  document: "/contribute/document",
};

/** The name and form for a saved draft's type, or null when it has no form any more. */
export function draftType(
  classKey: string,
  intents: readonly ContributionIntent[],
): { label: string; route: string } | null {
  const listed = intents.find((i) => i.key === classKey);
  if (listed) return { label: listed.label, route: listed.route };
  const route = UNLISTED_ROUTES[classKey];
  return route ? { label: plainContributeClassLabel(classKey, titleCaseKey(classKey)), route } : null;
}

/**
 * Words people type that appear in neither the name nor the description.
 * English and romanised words only.
 */
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  structure: ["mandir", "temple", "shrine", "pagoda", "monastery", "vihara", "bahal", "bahi", "math", "pati", "sattal", "dharmashala", "hiti", "dhunge dhara", "fountain", "well", "pond", "pokhari", "palace", "durbar", "house", "bridge", "architecture"],
  iconography: ["picture", "art", "artwork", "sculpture", "murti", "idol", "paubha", "thangka", "mural", "carving", "mask", "bronze"],
  monument: ["stupa", "chaitya", "chorten", "pillar", "stele", "memorial"],
  deity: ["god", "goddess", "devi", "devta", "bodhisattva", "buddha", "bhairava"],
  tradition: ["custom", "practice", "belief", "craft", "music", "dance", "song", "food", "cuisine", "language", "folklore", "story", "religion"],
  location: ["village", "town", "city", "tole", "tol", "square", "chowk", "river", "hill", "district", "area", "location"],
  period: ["era", "age", "dynasty", "century", "malla", "licchavi", "lichhavi", "shah", "rana"],
  calendar: ["date", "tithi", "month", "year"],
  syncretism: ["same god", "alias", "avatar"],
  person: ["king", "queen", "ruler", "artist", "artisan", "priest", "scholar", "architect", "sculptor", "donor", "ancestor", "biography"],
  guthi: ["trust", "organisation", "organization", "association", "institution"],
  caste_group: ["caste", "ethnic", "ethnicity", "clan", "community", "janajati", "newar"],
  ritual: ["puja", "worship", "ceremony", "offering", "prayer", "rite", "vrata"],
  festival: ["jatra", "mela", "parba", "chariot", "rath", "dashain", "tihar", "procession", "celebration"],
  event: ["earthquake", "war", "battle", "fire", "history", "disaster", "restoration"],
  production: ["construction", "built", "made", "builder", "craftsmanship", "commission"],
  consecration: ["pratishtha", "blessing", "sacred"],
  enshrinement: ["installation", "sanctum"],
  transfer_of_custody: ["ownership", "handover", "caretaker", "custody", "theft", "repatriation"],
  kumari_tenure: ["kumari"],
  kumari_selection: ["kumari"],
  kumari_retirement: ["kumari"],
  source: ["photo", "photograph", "article", "paper", "website", "manuscript", "inscription", "shilalekh", "oral history", "interview", "citation", "reference"],
  data_source: ["reference", "citation", "proof"],
  assertion: ["fact", "statement", "evidence"],
  entity_proposal: ["duplicate", "merge"],
  entity: ["other", "object", "artifact", "artefact"],
  object: ["artifact", "artefact", "coin", "vessel", "lamp", "bell", "jewellery", "jewelry", "textile", "weapon", "tool"],
  manuscript: ["book", "codex", "palm leaf", "thyasaphu", "scripture", "pothi"],
  document: ["letter", "deed", "report", "file", "record", "archive"],
};

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/** How well one search word fits a type; lower is better, null is no match. */
function wordScore(intent: ContributionIntent, word: string): number | null {
  const named = [...words(intent.label), ...(SYNONYMS[intent.key] ?? []).flatMap(words)];
  if (named.includes(word)) return 0;
  if (named.some((w) => w.startsWith(word))) return 1;
  const described = `${intent.label} ${intent.shortDescription} ${intent.description} ${intent.key}`.toLowerCase();
  return described.includes(word) ? 2 : null;
}

/** Types matching every word of the query, best match first. */
export function searchIntents(intents: ContributionIntent[], query: string): ContributionIntent[] {
  const wanted = words(query);
  if (wanted.length === 0) return [];
  return intents
    .flatMap((intent) => {
      let total = 0;
      for (const word of wanted) {
        const score = wordScore(intent, word);
        if (score === null) return [];
        total += score;
      }
      return [{ intent, total }];
    })
    .sort((a, b) => a.total - b.total)
    .map((m) => m.intent);
}
