/** Pure citation formatters for a heritage record page. */

export type CitationStyle = "apa" | "mla" | "chicago" | "bibtex";

export const CITATION_STYLES: { style: CitationStyle; label: string }[] = [
  { style: "apa", label: "APA" },
  { style: "mla", label: "MLA" },
  { style: "chicago", label: "Chicago" },
  { style: "bibtex", label: "BibTeX" },
];

export interface CitationSource {
  title: string;
  publisher: string;
  url: string;
  year: number;
  accessed: Date;
  /** The record's stable identifier (Wikidata QID or local reference), so the citation survives a URL change. */
  identifier?: string;
  /** Names of the sources the record itself rests on; the citation says whose data this is. */
  basedOn?: string[];
  /** True when a source the record cited has since been removed; the citation says so. */
  sourceRemoved?: boolean;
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

/** What the record rests on, so a citation of the page also credits the evidence behind it. */
function provenanceNote(s: CitationSource): string {
  const parts: string[] = [];
  if (s.basedOn?.length) parts.push(`Data from: ${s.basedOn.join("; ")}.`);
  if (s.sourceRemoved) parts.push("A source this record once cited has since been removed.");
  return parts.join(" ");
}

function bibtexEscape(value: string): string {
  return value.replace(/[{}\\]/g, (c) => `\\${c}`);
}

export function formatCitation(style: CitationStyle, s: CitationSource): string {
  const d = s.accessed.getUTCDate();
  const m = s.accessed.getUTCMonth();
  const y = s.accessed.getUTCFullYear();
  const id = s.identifier ? ` [Record ${s.identifier}]` : "";
  const note = provenanceNote(s);
  const tail = note ? ` ${note}` : "";
  switch (style) {
    case "apa":
      return `${s.title}${id}. (${s.year}). ${s.publisher}. ${s.url}${tail}`;
    case "mla":
      return `"${s.title}${id}." ${s.publisher}, ${s.year}, ${s.url}. Accessed ${d} ${MLA_MONTHS[m]} ${y}.${tail}`;
    case "chicago":
      return `${s.publisher}. "${s.title}${id}." ${s.year}. Accessed ${MONTHS[m]} ${d}, ${y}. ${s.url}.${tail}`;
    case "bibtex": {
      const key = `heritagegraph_${(s.identifier ?? s.title).replace(/[^A-Za-z0-9]+/g, "_")}`;
      const accessed = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const noteText = [s.identifier ? `Record ${s.identifier}.` : "", `Accessed ${accessed}.`, note]
        .filter(Boolean)
        .join(" ");
      return [
        `@misc{${key},`,
        `  title = {${bibtexEscape(s.title)}},`,
        `  author = {{${bibtexEscape(s.publisher)}}},`,
        `  year = {${s.year}},`,
        `  howpublished = {\\url{${s.url}}},`,
        `  note = {${bibtexEscape(noteText)}}`,
        "}",
      ].join("\n");
    }
  }
}
