import type { HgIconName } from "@/components/hg-icon";

/** Checked in order against the record type, then the category. */
const RECORD_ICON: [RegExp, HgIconName][] = [
  [/deity/i, "deity"],
  [/person|kumari/i, "person"],
  [/place|location/i, "place"],
  [/festival/i, "festival"],
  [/ritual/i, "ritual"],
  [/guthi|caste|community/i, "community"],
  [/monument|structure/i, "heritage-site"],
  [/calendar|period|event/i, "calendar"],
  [/tradition/i, "oral-history"],
  [/artifact|iconograph/i, "artifact"],
];

export function recordIcon(recordType?: string | null, category?: string | null): HgIconName {
  const kind = `${recordType ?? ""} ${category ?? ""}`;
  return RECORD_ICON.find(([pattern]) => pattern.test(kind))?.[1] ?? "manuscript";
}
