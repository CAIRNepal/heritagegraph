/**
 * The HeritageGraph contribution questionnaire, in the one-question-per-screen survey format.
 *
 * Ported from `govsim-survey/src/heritage.schema.template.js`. The per-type questions come from
 * `heritage-survey-data.json`, a snapshot of the ontology registry (`/api/v1/cidoc/schema/registry/`) with its
 * plain-language labels. To refresh it, regenerate the data in the survey project
 * (`python3 src/heritage_schema.py --refresh`) and copy the `H` object from `citizen.schema.js` here.
 *
 * Questions mirror `/contribute`: the hub choice (add new / update / connect), the "Browse by kind" type list,
 * every registry question for the 25 types that use the generic form, and the hand-built pages for Evidence
 * record, Same thing two records and Connect two records. "Search & pick" questions are typed names: this form
 * does not search records.
 */

import data from "./heritage-survey-data.json";
import type { Answers, SurveyDefinition, SurveyItem, SurveyOption, SurveySection, Translate } from "./types";

interface HeritageType {
  key: string;
  label: string;
  short: string;
  about: string;
  items?: SurveyItem[];
}

interface HeritageData {
  schema_version: string;
  /** `[key, label, description, typeKeys]` */
  kinds: [string, string, string, string[]][];
  types: Record<string, HeritageType>;
  predicates: [string, string][];
  predicate_codes: Record<string, string>;
}

const H = data as unknown as HeritageData;

const is =
  (k: string, ...v: string[]) =>
  (a: Answers) =>
    v.includes(String(a[k] ?? ""));
const and =
  (...fs: ((a: Answers) => boolean)[]) =>
  (a: Answers) =>
    fs.every((f) => f(a));
const YN = ["Yes", "No"];
const KIND_OF: Record<string, string> = Object.fromEntries(
  H.kinds.flatMap(([k, , , ks]) => ks.map((x) => [x, k])),
);
const typeOf = (a: Answers): string =>
  a["H.path"] === "new" || a["H.path"] === "update" ? String(a[`H.type.${a["H.kind"]}`] ?? "") : "";
const generic = (a: Answers) => {
  const k = typeOf(a);
  return !!k && !!H.types[k]?.items;
};
const editing = is("H.path", "update");
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Record kinds offered by "Same thing, two records" and "Connect two records" (their slugs are stored). */
const RECORD_KINDS: [string, string][] = [
  ["person", "Person"],
  ["location", "Place"],
  ["event", "Historical event"],
  ["source", "Book or document"],
  ["guthi", "Guthi"],
  ["deity", "Deity"],
  ["monument", "Monument"],
  ["tradition", "Tradition"],
  ["historicalperiod", "Historical period"],
  ["architecturalstructure", "Building or temple"],
  ["ritualevent", "Ritual"],
  ["festival", "Festival"],
  ["castegroup", "Community group"],
];

/** The kind of record, lower-case in English and translated in Nepali (which has no capitals). */
const kindName = (v: unknown, t: Translate) => {
  const l = RECORD_KINDS.find((x) => x[0] === v)?.[1] ?? "Record";
  return t(l) === l ? lower(l) : t(l);
};

const ACCEPTED: Record<string, string> = {
  "Image Dataset": "Accepted: images.",
  "PDF Document": "Accepted: PDF.",
  "Oral History Recording": "Accepted: audio or video.",
  "Field Survey Dataset": "Accepted: .csv, .xlsx, .ods, .json.",
  "Archival Record": "Accepted: images and PDF.",
};

/** One section per type that uses the generic contribution form. */
const typeSections: SurveySection[] = Object.values(H.types)
  .filter((t) => t.items)
  .map((t) => ({
    id: t.key,
    title: `About this ${lower(t.label)}`,
    intro: "Write in everyday language. Skip anything you don't know.",
    when: (a: Answers) => typeOf(a) === t.key,
    items: [{ type: "note", html: `<p>${t.about}</p>` } as SurveyItem, ...(t.items ?? [])],
  }));

const year = new Date().getFullYear();

export const HERITAGE_SURVEY: SurveyDefinition = {
  id: "citizen",
  prefix: "HG",
  csv: "heritage_contributions.csv",
  version: `heritage-1.0 (registry ${H.schema_version.slice(0, 8)})`,
  short: "HeritageGraph contribution",
  audience: "HeritageGraph · Contribute",
  title: "Share what you know",
  lede: "You don't need technical knowledge. Choose whether you're adding something new or improving a record that already exists. A reviewer checks every submission before it is published.",
  facts: [
    ["doc", "Temples, people, festivals, documents", "27 kinds of heritage record, or “Something else” if none fits"],
    ["clock", "Skip what you don't know", "Only a few questions are required. Pause any time and resume with your code"],
    ["lock", "Reviewed before publishing", "A reviewer checks every submission before it is published"],
  ],
  footer:
    "HeritageGraph: preserving cultural heritage and identity through knowledge graphs. A reviewer checks every contribution before it is published.",
  thanks: "Thank you — your contribution has been sent for review.",
  closing:
    "Reviewers will check it before it is published. Records with a source are far more useful to researchers and are easier for reviewers to accept.",
  start: "Start contributing",
  modes: ["Self-completed online"],
  defaultReq: false,
  skipNote: "Skip anything you don't know.",
  listCol: ["Type", "contribution_type"],
  contactFields: { phone: "AV.3p", email: "AV.3e" },
  outline: [
    { title: "What you want to do" },
    { title: "What kind of record it is" },
    { title: "About it", when: true },
    { title: "Your source" },
    { title: "May a reviewer contact you?" },
  ],
  config: { accepting: true, closes: null },
  sections: [
    // ============================================================ hub
    {
      id: "HUB",
      title: "Share what you know",
      intro:
        "Choose whether you're adding something new, improving a record that already exists, or connecting two records.",
      items: [
        {
          id: "H.path",
          col: "H.path",
          type: "single",
          req: "hard",
          label: "What would you like to do?",
          opts: [
            ["new", "Add something new — a temple, person, festival, or document that isn't in the system yet"],
            ["update", "Update something already here — fix or add details to a record that already exists"],
            ["connect", "Connect two records — for example a temple and a deity, with the evidence for the link"],
          ],
        },
      ],
    },
    // ============================================================ improve (update path)
    {
      id: "U",
      title: "Improve something already here",
      when: editing,
      intro: "Tell us which record you want to update. Then change the fields you need — don't create a duplicate.",
      items: [
        {
          id: "U.record",
          col: "U.record",
          type: "text",
          req: "hard",
          label: "Which record do you want to update?",
          ph: "e.g. Kasthamandap, Annapurna, Indra Jatra",
        },
        {
          id: "U.link",
          col: "U.link",
          type: "text",
          label: "Its HeritageGraph link or record number, if you have it",
          ph: "e.g. https://…/knowledge/structure/123",
        },
      ],
    },
    // ============================================================ what are you adding?
    {
      id: "T",
      title: "What kind of record",
      when: is("H.path", "new", "update"),
      intro: "Pick the closest match. If you're unsure, choose “Something else”.",
      items: [
        {
          id: "H.kind",
          col: "H.kind",
          type: "single",
          req: "hard",
          label: (a, t) => t(editing(a) ? "What kind of record is it?" : "What are you adding?"),
          hint: "Pick the closest match. If you're unsure, choose Places & things, then “Something else”.",
          opts: H.kinds.map(([k, l, d]) => [k, `${l} — ${d}`] as const),
        },
        ...H.kinds.map(
          ([k, l, , ks]): SurveyItem => ({
            id: `H.type.${k}`,
            col: `H.type.${k}`,
            type: "single",
            req: "hard",
            when: is("H.kind", k),
            label: `${l}: which of these is it?`,
            opts: (a: Answers): SurveyOption[] =>
              ks
                .filter((x) => !(editing(a) && x === "entity_proposal"))
                .map((x) => [x, `${H.types[x].label} — ${H.types[x].short}`] as const),
          }),
        ),
      ],
    },
    // ============================================================ the 25 generic forms
    ...typeSections,
    // ============================================================ Evidence record (/contribute/data-source)
    {
      id: "DS",
      title: "Upload a data source",
      when: (a) => typeOf(a) === "data_source",
      intro:
        "Register archival records, images, field surveys, oral histories, and other source material for the knowledge graph.",
      items: [
        {
          id: "DS.type",
          col: "DS.type",
          type: "single",
          req: "hard",
          label: "Source type",
          opts: [
            "Archival Record",
            "Field Survey Dataset",
            "Oral History Recording",
            "Image Dataset",
            "PDF Document",
            "Published Source",
            "Inscription",
            "Web Resource",
          ],
        },
        { id: "DS.name", col: "DS.name", type: "text", req: "hard", label: "Name", ph: "e.g. Bhaktapur Durbar Square survey photos 2024" },
        { id: "DS.author", col: "DS.author", type: "text", label: "Author / collector", ph: "CAIR-Nepal Field Team" },
        { id: "DS.citation", col: "DS.citation", type: "long", label: "Citation", hint: "Formal citation string (e.g. APA, Chicago, …)" },
        { id: "DS.url", col: "DS.url", type: "text", label: "External URL", ph: "https://…" },
        { id: "DS.notes", col: "DS.notes", type: "long", label: "Notes", hint: "Any additional context about this source…" },
        {
          id: "DS.file",
          col: "DS.file",
          type: "text",
          label: "Where is the file?",
          hint: (a, t) =>
            `${t("This form cannot take uploads. Paste a link to the file (for example a shared drive), or say where it is kept.")} ${t(
              ACCEPTED[String(a["DS.type"] ?? "")] || "Accepted: any file.",
            )}`,
          ph: "https://…",
        },
        { type: "note", html: "<p><b>DataCite metadata.</b> Optional — improves discoverability.</p>" },
        { id: "DS.doi", col: "DS.doi", type: "text", label: "Identifier / DOI", ph: "10.5281/zenodo.123456" },
        { id: "DS.creator", col: "DS.creator", type: "text", label: "Creator", ph: "Name of creator or institution" },
        { id: "DS.publisher", col: "DS.publisher", type: "text", label: "Publisher", ph: "CAIR-Nepal" },
        { id: "DS.year", col: "DS.year", type: "number", label: "Publication year", min: 1800, max: year + 1, ph: String(year) },
        {
          id: "DS.restype",
          col: "DS.restype",
          type: "single",
          label: "Resource type",
          opts: ["Dataset", "Image", "Sound", "Text", "PhysicalObject", "Collection", "Software"],
        },
        {
          id: "DS.access",
          col: "DS.access",
          type: "single",
          label: "Access tier",
          hint: "Traditional Knowledge labels from Local Contexts help communicate community protocols for this source.",
          opts: ["Public — no restrictions", "Organization only", "Community only", "Sensitive / Indigenous knowledge"],
        },
        {
          id: "DS.tk",
          col: "DS.tk",
          type: "multi",
          req: "hard",
          when: is("DS.access", "Sensitive / Indigenous knowledge"),
          label: "TK Labels",
          hint: "Sensitive indigenous sources are restricted to staff and reviewers. At least one TK Label must be selected.",
          opts: [
            "TK Attribution",
            "TK Clan",
            "TK Family",
            "TK Multiple Community",
            "TK Community Voice",
            "TK Creative",
            "TK Verified",
            "TK Non-Verified",
            "TK Seasonal",
            "TK Women General",
            "TK Men General",
            "TK Secret / Sacred",
          ],
        },
      ],
    },
    // ============================================================ Same thing, two records (/contribute/entity-proposal)
    {
      id: "EP",
      title: "Link duplicate records",
      when: (a) => typeOf(a) === "entity_proposal",
      intro: "Propose that two or more existing records refer to the same real place, person, or thing.",
      items: [
        { id: "EP.name", col: "EP.name", type: "text", req: "hard", label: "Preferred name", ph: "e.g. Prithvi Narayan Shah" },
        { id: "EP.kind", col: "EP.kind", type: "single", req: "hard", label: "What kind of thing?", opts: RECORD_KINDS },
        { id: "EP.aliases", col: "EP.aliases", type: "long", label: "Other names (optional)", hint: "One per line, or separated by commas." },
        {
          id: "EP.records",
          col: "EP.records",
          type: "long",
          req: "hard",
          label: (a, t) => t("Records to link: which {kind} records are the same thing?", { kind: kindName(a["EP.kind"], t) }),
          hint: "Name or link of each existing record, one per line. At least one is required to submit.",
        },
        {
          id: "EP.evidence",
          col: "EP.evidence",
          type: "long",
          label: "Supporting evidence",
          hint: "Optional, but recommended before submit: a book, inscription, archive record or link that shows they are the same.",
        },
        { id: "EP.note", col: "EP.note", type: "long", label: "Note for reviewers" },
        {
          id: "EP.ids",
          col: "EP.ids",
          type: "long",
          label: "External identifiers (optional)",
          hint: "One per line, e.g. wikidata: https://www.wikidata.org/entity/Q42",
        },
        {
          id: "EP.resolution",
          col: "EP.resolution",
          type: "single",
          req: "hard",
          label: "Resolution",
          opts: [
            ["new_cluster", "Create new cluster"],
            ["existing_cluster", "Link anchors to existing cluster"],
          ],
        },
        {
          id: "EP.cluster",
          col: "EP.cluster",
          type: "text",
          req: "hard",
          when: is("EP.resolution", "existing_cluster"),
          label: "Which existing cluster?",
          ph: "Name or link of the cluster",
        },
      ],
    },
    // ============================================================ Connect two records (/contribute/relationship-proposal)
    {
      id: "R",
      title: "Propose a relationship",
      when: is("H.path", "connect"),
      intro: "Connect two existing records (for example a temple and a deity) and attach the evidence that supports the link.",
      items: [
        { id: "R.from_type", col: "R.from_type", type: "single", req: "hard", label: "From: what kind of record?", opts: RECORD_KINDS },
        {
          id: "R.from",
          col: "R.from",
          type: "text",
          req: "hard",
          label: (a, t) => t("Which {kind}?", { kind: kindName(a["R.from_type"], t) }),
          ph: "Name or link of the record",
        },
        {
          id: "R.predicate",
          col: "R.predicate",
          type: "combo",
          req: "hard",
          list: H.predicates,
          label: "How they connect",
          hint: "Start typing and pick from the list.",
          ph: "e.g. carried out by, commissioned by",
        },
        { id: "R.to_type", col: "R.to_type", type: "single", req: "hard", label: "To: what kind of record?", opts: RECORD_KINDS },
        {
          id: "R.to",
          col: "R.to",
          type: "text",
          req: "hard",
          label: (a, t) => t("Which {kind}?", { kind: kindName(a["R.to_type"], t) }),
          ph: "Name or link of the record",
        },
        { id: "R.evidence", col: "R.evidence", type: "long", req: "hard", label: "Main evidence", hint: "Required — the source that supports this link." },
        { id: "R.extra_evidence", col: "R.extra_evidence", type: "long", label: "Extra evidence (optional)" },
        { id: "R.when", col: "R.when", type: "text", label: "When (optional)", ph: "e.g. 1647, 17th century, or a date range" },
        {
          id: "R.confidence",
          col: "R.confidence",
          type: "single",
          req: "hard",
          label: "How sure are you?",
          opts: ["Certain", "Likely", "Uncertain", "Speculative"],
        },
        { id: "R.note", col: "R.note", type: "long", label: "Note for reviewers (optional)" },
      ],
    },
    // ============================================================ asked on every generic form
    {
      id: "SRC",
      title: "Your source",
      when: generic,
      intro: "A book, inscription, museum label, interview, a site visit, or your own community knowledge all count.",
      items: [
        {
          id: "source_citation",
          col: "source_citation",
          type: "long",
          label: "What's your source for this?",
          hint: "How do you know this? A book, inscription, museum label, interview, a site visit, or your own community knowledge all count. This travels with the record so others can check it. Optional, but records with a source are far more useful to researchers and are easier for reviewers to accept.",
        },
      ],
    },
    // ============================================================ contact (replaces sign-in)
    {
      id: "AV",
      title: "May a reviewer contact you?",
      items: [
        {
          type: "note",
          html: "<p>On HeritageGraph, contributions are tied to your account so reviewers can follow up. Here that is <b>optional</b>. Contact details are kept separately from your contribution and used only for questions about it.</p>",
        },
        { id: "AV.1", col: "AV.1", type: "single", label: "May a reviewer contact you about this contribution?", opts: YN },
        { id: "AV.2", col: "AV.2", type: "single", label: "Which contact method would you prefer?", opts: ["Phone", "Email"], when: is("AV.1", "Yes") },
        {
          id: "AV.3p",
          type: "tel",
          contact: true,
          label: "Phone number",
          ph: "98XXXXXXXX",
          when: and(is("AV.1", "Yes"), is("AV.2", "Phone")),
        },
        {
          id: "AV.3e",
          type: "email",
          contact: true,
          label: "Email address",
          ph: "name@example.com",
          when: and(is("AV.1", "Yes"), is("AV.2", "Email")),
        },
      ],
    },
  ],
  derived: [
    ["contribution_type", (a) => (a["H.path"] === "connect" ? "relationship_proposal" : typeOf(a))],
    [
      "contribution_type_label",
      (a) => (a["H.path"] === "connect" ? "Connect two records" : typeOf(a) ? H.types[typeOf(a)].label : ""),
    ],
    ["hub_category", (a) => KIND_OF[typeOf(a)] || ""],
    ["relation_predicate_code", (a) => H.predicate_codes[String(a["R.predicate"] ?? "")] || ""],
  ],
};
