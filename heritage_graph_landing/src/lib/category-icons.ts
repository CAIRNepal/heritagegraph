import type { HgIconName } from "@/components/hg-icon";
import type { HeritageCategory } from "@/lib/heritage-record";

/** The icon that stands for each record category, everywhere categories are listed. */
export const CATEGORY_ICON: Record<HeritageCategory, HgIconName> = {
  monuments: "temple",
  festivals: "festival",
  deities: "deity",
  persons: "person",
  guthis: "community",
  rituals: "ritual",
  places: "place",
  traditions: "oral-history",
  iconography: "artifact",
  events: "history",
  objects: "artifact",
  manuscripts: "manuscript",
  documents: "document",
};
