/** Pure citation formatters for a heritage record page. */

export type CitationStyle = "apa" | "mla" | "chicago";

export const CITATION_STYLES: { style: CitationStyle; label: string }[] = [
  { style: "apa", label: "APA" },
  { style: "mla", label: "MLA" },
  { style: "chicago", label: "Chicago" },
];

export interface CitationSource {
  title: string;
  publisher: string;
  url: string;
  year: number;
  accessed: Date;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** MLA abbreviates all months except May, June and July; September is "Sept.". */
const MLA_MONTHS = [
  "Jan.", "Feb.", "Mar.", "Apr.", "May", "June",
  "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec.",
];

export function formatCitation(style: CitationStyle, s: CitationSource): string {
  const d = s.accessed.getUTCDate();
  const m = s.accessed.getUTCMonth();
  const y = s.accessed.getUTCFullYear();
  switch (style) {
    case "apa":
      return `${s.title}. (${s.year}). ${s.publisher}. ${s.url}`;
    case "mla":
      return `"${s.title}." ${s.publisher}, ${s.year}, ${s.url}. Accessed ${d} ${MLA_MONTHS[m]} ${y}.`;
    case "chicago":
      return `${s.publisher}. "${s.title}." ${s.year}. Accessed ${MONTHS[m]} ${d}, ${y}. ${s.url}.`;
  }
}
