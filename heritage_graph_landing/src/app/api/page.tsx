import type { Metadata } from "next";
import { PUBLIC_API_URL } from "@/lib/config";
import { T } from "@/components/T";
import { ApiNav } from "@/components/api-docs/ApiNav";
import { EndpointCard, type Endpoint } from "@/components/api-docs/EndpointCard";

export const metadata: Metadata = {
  title: "API | HeritageGraph",
  description:
    "Public, read-only HeritageGraph API: the catalog of published records, and the reviewed knowledge graph.",
};

const BASE = `${PUBLIC_API_URL}/api/v1/cidoc`;
const CATEGORY_KEYS =
  "monuments | festivals | deities | persons | guthis | rituals | places | traditions | iconography | events | objects | manuscripts | documents";

const CARD = `{
      "id": "Q1062530",
      "wikidata_id": "Q1062530",
      "ref": "hg-structure-12",
      "category": "monuments",
      "kind": "structure",
      "class_label": "Architectural structure",
      "name": "...",
      "name_ne": "...",
      "summary": "...",
      "type": "temple",
      "location": "...",
      "image": { "url": "...", "thumb_url": "...", "license": "CC BY-SA 4.0", ... } | null
    }`;

const endpoints: Endpoint[] = [
  {
    id: "records",
    titleKey: "apiDocs.endpoints.records.title",
    summaryKey: "apiDocs.endpoints.records.summary",
    title: "Records",
    path: "/api/v1/cidoc/public/records/",
    summary:
      "Browse and search the published catalog: one page of record cards, with how many results each category holds. This is the endpoint this site is built on.",
    params: [
      { name: "category", type: CATEGORY_KEYS, descriptionKey: "apiDocs.endpoints.records.params.category", description: "Optional. Omit for every category. Unknown values return 400." },
      { name: "q", type: "string", descriptionKey: "apiDocs.endpoints.records.params.q", description: "Optional text search across names (Nepali labels included) and descriptions." },
      { name: "has_image", type: "boolean", descriptionKey: "apiDocs.endpoints.records.params.has_image", description: "Only records with a credited image." },
      { name: "sort", type: "name | recent", descriptionKey: "apiDocs.endpoints.records.params.sort", description: "Default name. recent is newest first, across categories." },
      { name: "page", type: "integer", descriptionKey: "apiDocs.endpoints.records.params.page", description: "1-based page." },
      { name: "page_size", type: "integer", descriptionKey: "apiDocs.endpoints.records.params.page_size", description: "Default 24, maximum 60. Where several record kinds are merged, pages deeper than 600 results return 400: narrow the search or use cursor." },
      { name: "cursor", type: "string", descriptionKey: "apiDocs.endpoints.records.params.cursor", description: "Walks any list by name: send *, then each answer's next_cursor until it is null. page is then ignored." },
      { name: "script, language, subject_area", type: "string", descriptionKey: "apiDocs.endpoints.records.params.manuscriptFilters", description: "With category=manuscripts only; any other category answers 400." },
      { name: "object_type, material, keeper", type: "string", descriptionKey: "apiDocs.endpoints.records.params.objectFilters", description: "With category=objects only." },
      { name: "document_type, language", type: "string", descriptionKey: "apiDocs.endpoints.records.params.documentFilters", description: "With category=documents only." },
    ],
    curl: `curl "${BASE}/public/records/?category=monuments&q=stupa&page_size=12"`,
    fetch: `const res = await fetch(
  "${BASE}/public/records/?category=monuments&q=stupa&page_size=12",
);
const data = await res.json();`,
    response: `{
  "q": "stupa",
  "category": "monuments",
  "counts": { "monuments": 0, "festivals": 0, "deities": 0,
              "persons": 0, "guthis": 0, "rituals": 0, "places": 0,
              "traditions": 0, "iconography": 0, "events": 0,
              "objects": 0, "manuscripts": 0, "documents": 0 },
  "total": 0,
  "page": 1,
  "page_size": 12,
  "total_pages": 1,
  "results": [
    ${CARD}
  ]
}`,
    notesKey: "apiDocs.endpoints.records.notes",
    notes:
      "counts reflect the current q and has_image across all categories. id is the Wikidata QID when the record has one, else its local reference; ref is always the local reference.",
  },
  {
    id: "record",
    titleKey: "apiDocs.endpoints.record.title",
    summaryKey: "apiDocs.endpoints.record.summary",
    title: "Record",
    path: "/api/v1/cidoc/public/records/{id}/",
    summary:
      "One published record with its narrative, catalogue facts, credited images, sources, ontology class and its accepted relations to other published records.",
    params: [
      {
        name: "id",
        descriptionKey: "apiDocs.endpoints.record.params.id",
        type: "string",
        required: true,
        description: "A Wikidata QID (Q1062530) or a local reference (hg-structure-12). A non-canonical id redirects (308) to the canonical one.",
      },
    ],
    curl: `curl "${BASE}/public/records/Q1062530/"`,
    fetch: `const res = await fetch("${BASE}/public/records/Q1062530/");
if (!res.ok) throw new Error(String(res.status));
const record = await res.json();`,
    response: `{
  ...card fields,
  "labels": { "en": "...", "ne": "..." },
  "paragraphs": ["..."],
  "facts": [ { "label": "Built", "value": "1702" } ],
  "coordinates": { "lat": 27.67, "lng": 85.43 } | null,
  "media": [ { "url": "...", "license": "...", "artist": "..." } ],
  "relations": [
    { "predicate": "dedicated_to", "label": "Dedicated to", "direction": "out",
      "source_citation": "...",
      "target": { "id": "...", "name": "...", "category": "deities",
                  "linkable": true, "date": "", "date_label": "" } }
  ],
  "sources": [ { "name": "Wikidata", "citation": "...", "url": "..." } ],
  "relation_groups": [ { "predicate": "dedicated_to", "label": "Dedicated to", "direction": "out", "total": 1 } ],
  "events": [ { "type": "production", "label": "Production", "date": "1702",
                "parts": [ { "role": "Place", "name": "...", "id": "..." } ] } ],
  "events_total": 1,
  "ontology": { "class_label": "...", "class_iri": "...", "crm_label": "...", "crm_iri": "..." },
  "external_ids": { "wikidata": "https://www.wikidata.org/wiki/Q1062530" },
  "license": "...",
  "licence": { "name": "CC0 1.0", "url": "https://creativecommons.org/publicdomain/zero/1.0/" },
  "updated_at": "2026-01-01T00:00:00+00:00"
}`,
    notesKey: "apiDocs.endpoints.record.notes",
    notes:
      "Unpublished, restricted and unknown records are 404. Relations come only from accepted claims whose other end is also published.",
  },
  {
    id: "relations",
    titleKey: "apiDocs.endpoints.relations.title",
    summaryKey: "apiDocs.endpoints.relations.summary",
    title: "Record relations",
    path: "/api/v1/cidoc/public/records/{id}/relations/",
    summary:
      "All of one record's relations, a page at a time. A record itself lists at most 60; relation_groups says how many there are of each sort.",
    params: [
      { name: "id", type: "string", required: true, descriptionKey: "apiDocs.endpoints.record.params.id", description: "A Wikidata QID or a local reference." },
      { name: "predicate", type: "string", descriptionKey: "apiDocs.endpoints.relations.params.predicate", description: "Only this predicate code." },
      { name: "direction", type: "out | in", descriptionKey: "apiDocs.endpoints.relations.params.direction", description: "Omit for both." },
      { name: "page", type: "integer", descriptionKey: "apiDocs.endpoints.records.params.page", description: "1-based page." },
      { name: "page_size", type: "integer", descriptionKey: "apiDocs.endpoints.relations.params.page_size", description: "Default 24, maximum 100." },
    ],
    curl: `curl "${BASE}/public/records/Q1062530/relations/?page_size=100"`,
    fetch: `const res = await fetch("${BASE}/public/records/Q1062530/relations/?page_size=100");
const data = await res.json();`,
    response: `{
  "id": "...",
  "total": 0,
  "page": 1,
  "page_size": 100,
  "total_pages": 1,
  "groups": [ { "predicate": "...", "direction": "in", "label": "...", "total": 0 } ],
  "results": [ ...same shape as a record's relations ]
}`,
    notesKey: "apiDocs.endpoints.record.notes",
    notes:
      "Unpublished, restricted and unknown records are 404. Relations come only from accepted claims whose other end is also published.",
  },
  {
    id: "graph",
    titleKey: "apiDocs.endpoints.graph.title",
    summaryKey: "apiDocs.endpoints.graph.summary",
    title: "Knowledge graph",
    path: "/api/v1/cidoc/kg/graph/",
    summary:
      "The reviewed public knowledge graph as nodes and edges, typed by ontology class, with provenance for every edge backed by a claim. The museum and the graph view render this.",
    params: [
      { name: "include_lux", type: "none | linked", descriptionKey: "apiDocs.endpoints.graph.params.include_lux", description: "Also return Yale LUX collection records linked to the graph. Default none." },
      { name: "node_limit", type: "integer", descriptionKey: "apiDocs.endpoints.graph.params.node_limit", description: "Default 2000, maximum 5000." },
      { name: "edge_limit", type: "integer", descriptionKey: "apiDocs.endpoints.graph.params.edge_limit", description: "Default 3000, maximum 10000." },
    ],
    curl: `curl "${BASE}/kg/graph/?include_lux=none"`,
    fetch: `const res = await fetch("${BASE}/kg/graph/?include_lux=none");
const graph = await res.json();`,
    response: `{
  "graph": "https://cair-nepal.org/heritagegraph/graph/public",
  "scope": "reviewed",
  "nodes": [ { "id": "<resource IRI>", "types": ["<class IRI>"], "label": "...",
               "comment": "...", "lat": "...", "long": "...",
               "clusterAliases": [], "recordSource": { ... } } ],
  "edges": [ { "source": "<IRI>", "target": "<IRI>", "predicate": "<IRI>",
               "predicateLabel": "...",
               "provenance": { "source": "...", "confidence": "...", ... } | null } ],
  "counts": { "nodes": 0, "edges": 0, "edgesWithProvenance": 0 }
}`,
    notesKey: "apiDocs.endpoints.graph.notes",
    notes:
      "Served from a shared cache that is refreshed whenever the graph changes; the X-KG-Cache header says hit, stale (served while it rebuilds) or built. Records judged to be the same subject are merged into one node.",
  },
  {
    id: "neighborhood",
    titleKey: "apiDocs.endpoints.neighborhood.title",
    summaryKey: "apiDocs.endpoints.neighborhood.summary",
    title: "Neighbourhood",
    path: "/api/v1/cidoc/kg/neighborhood/",
    summary: "Every edge into and out of one resource in the public graph, for expanding a node.",
    params: [
      { name: "uri", type: "string", required: true, descriptionKey: "apiDocs.endpoints.neighborhood.params.uri", description: "The resource IRI (a node id from the graph)." },
      { name: "limit", type: "integer", descriptionKey: "apiDocs.endpoints.neighborhood.params.limit", description: "Default 50, maximum 200." },
      { name: "include_lux", type: "none | linked", descriptionKey: "apiDocs.endpoints.neighborhood.params.include_lux", description: "Also follow links to Yale LUX records." },
    ],
    curl: `curl "${BASE}/kg/neighborhood/?uri=<resource IRI>&limit=60"`,
    fetch: `const params = new URLSearchParams({ uri: nodeId, limit: "60" });
const res = await fetch(\`${BASE}/kg/neighborhood/?\${params}\`);
const { edges } = await res.json();`,
    response: `{
  "uri": "<resource IRI>",
  "count": 1,
  "edges": [ { "direction": "outbound", "predicate": "<IRI>",
               "value": "<IRI or literal>", "valueLabel": "...", "valueType": "<class IRI>" } ]
}`,
  },
];

export default function ApiPage() {
  const schemaUrl = `${PUBLIC_API_URL}/schema/public/`;
  return (
    <div className="mx-auto max-w-5xl px-5 py-12 md:px-8 md:py-16">
      <h1 className="text-display">
        <T k="apiDocs.page.title" />
      </h1>
      <p className="mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
        <T k="apiDocs.page.intro" />
      </p>

      <div className="mt-8 grid gap-4 border bg-surface-low p-5 md:grid-cols-2">
        <div>
          <span className="label-caps text-secondary"><T k="apiDocs.page.baseUrl" /></span>
          <p className="mt-1 break-all font-mono text-sm">{BASE}/</p>
        </div>
        <div>
          <span className="label-caps text-secondary"><T k="apiDocs.page.schema" /></span>
          <p className="mt-1 break-all font-mono text-sm">
            <a className="text-accent underline underline-offset-2" href={schemaUrl}>
              {schemaUrl}
            </a>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            <T k="apiDocs.page.schemaHintPre" /> <span className="font-mono">?format=json</span>{" "}
            <T k="apiDocs.page.schemaHintPost" />
          </p>
        </div>
      </div>

      <ApiNav items={endpoints} />

      <div className="mt-8 flex flex-col gap-8">
        {endpoints.map((e) => (
          <EndpointCard key={e.id} endpoint={e} />
        ))}
      </div>
    </div>
  );
}
