import type { HgIconName } from "@/components/hg-icon";
import type { CollectionKey, RelationKey } from "@/lib/catalog-api";

export type FilterKey = RelationKey | CollectionKey | "country" | "period" | "type" | "place";

/** The icon that stands for each filter, in the panel and on its chip. */
export const FILTER_ICON: Record<FilterKey, HgIconName> = {
  within: "place",
  deity: "deity",
  tradition: "oral-history",
  festival: "festival",
  type: "heritage-site",
  period: "history",
  country: "map",
  place: "place",
  script: "manuscript",
  language: "language",
  subject_area: "ontology",
  object_type: "artifact",
  material: "craft",
  keeper: "heritage-site",
  document_type: "document",
};

const TYPE_ICONS: Record<string, HgIconName> = {
  temple: "temple",
  stupa: "stupa",
  chaitya: "chaitya",
  religiousstructure: "temple",
  resthouse: "rest-house",
  pati: "rest-house",
  sattal: "rest-house",
  dharmashala: "rest-house",
};

export function typeIcon(value: string): HgIconName {
  return TYPE_ICONS[value.toLowerCase()] ?? "heritage-site";
}
