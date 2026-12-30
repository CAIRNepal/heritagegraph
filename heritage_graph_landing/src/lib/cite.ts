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
  /** The licence of the record's data, when the record states one. */
  licence?: { name: string; url?: string };
  /**
   * The published version being cited. With it, `url` should be that version's permanent
   * address, so a reader who follows the citation later sees the same facts and photographs.
   */
  version?: number;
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
  if (s.licence) {
    parts.push(`Data licence: ${s.licence.name}${s.licence.url ? ` (${s.licence.url})` : ""}.`);
  }
  return parts.join(" ");
}

function bibtexEscape(value: string): string {
  return value.replace(/[{}\\]/g, (c) => `\\${c}`);
}

/** " [Record hg-deity-4, version 3]", " [Version 3]", " [Record Q42]" or "". */
function recordTag(s: CitationSource): string {
  const parts = [s.identifier ? `Record ${s.identifier}` : "", s.version ? `version ${s.version}` : ""].filter(Boolean);
  if (parts.length === 0) return "";
  const text = parts.join(", ");
  return ` [${text.charAt(0).toUpperCase()}${text.slice(1)}]`;
}

export function formatCitation(style: CitationStyle, s: CitationSource): string {
  const d = s.accessed.getUTCDate();
  const m = s.accessed.getUTCMonth();
  const y = s.accessed.getUTCFullYear();
  const id = recordTag(s);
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
      const base = `heritagegraph_${(s.identifier ?? s.title).replace(/[^A-Za-z0-9]+/g, "_")}`;
      // Two versions of one record are two works to a reference manager.
      const key = s.version ? `${base}_v${s.version}` : base;
      const accessed = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const noteText = [s.identifier ? `Record ${s.identifier}.` : "", s.version ? `Version ${s.version}.` : "", `Accessed ${accessed}.`, note]
        .filter(Boolean)
        .join(" ");
      return [
        `@misc{${key},`,
        `  title = {${bibtexEscape(s.title)}},`,
        `  author = {{${bibtexEscape(s.publisher)}}},`,
        `  year = {${s.year}},`,
        ...(s.version ? [`  version = {${s.version}},`] : []),
        `  howpublished = {\\url{${s.url}}},`,
        `  note = {${bibtexEscape(noteText)}}`,
        "}",
      ].join("\n");
    }
  }
}
