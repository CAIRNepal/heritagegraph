import type { Metadata } from "next";
import { PUBLIC_API_URL } from "@/lib/config";
import { EndpointCard, type Endpoint } from "@/components/api-docs/EndpointCard";

export const metadata: Metadata = {
  title: "API | HeritageGraph",
  description:
    "Public, read-only HeritageGraph API: the catalog of published records, and the reviewed knowledge graph.",
};

const BASE = `${PUBLIC_API_URL}/api/v1/cidoc`;
const CATEGORY_KEYS = "monuments | festivals | deities | persons | guthis | rituals";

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
    title: "Records",
    path: "/api/v1/cidoc/public/records/",
    summary:
      "Browse and search the published catalog: one page of record cards, with how many results each category holds. This is the endpoint this site is built on.",
    params: [
      { name: "category", type: CATEGORY_KEYS, description: "Optional. Omit for every category. Unknown values return 400." },
      { name: "q", type: "string", description: "Optional text search across names (Nepali labels included) and descriptions." },
      { name: "has_image", type: "boolean", description: "Only records with a credited image." },
      { name: "sort", type: "name | recent", description: "Default name. recent is newest first, across categories." },
      { name: "page", type: "integer", description: "1-based page." },
      { name: "page_size", type: "integer", description: "Default 24, maximum 60. Pages deeper than 600 results return 400: narrow the search." },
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
              "persons": 0, "guthis": 0, "rituals": 0 },
  "total": 0,
  "page": 1,
  "page_size": 12,
  "total_pages": 1,
  "results": [
    ${CARD}
  ]
}`,
    notes:
      "counts reflect the current q and has_image across all categories. id is the Wikidata QID when the record has one, else its local reference; ref is always the local reference.",
  },
  {
    id: "record",
    title: "Record",
    path: "/api/v1/cidoc/public/records/{id}/",
    summary:
      "One published record with its narrative, catalogue facts, credited images, sources, ontology class and its accepted relations to other published records.",
    params: [
      {
        name: "id",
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
  "ontology": { "class_label": "...", "class_iri": "...", "crm_label": "...", "crm_iri": "..." },
  "external_ids": { "wikidata": "https://www.wikidata.org/wiki/Q1062530" },
  "license": "...",
  "updated_at": "2026-01-01T00:00:00+00:00"
}`,
    notes:
      "Unpublished, restricted and unknown records are 404. Relations come only from accepted claims whose other end is also published.",
  },
  {
    id: "graph",
    title: "Knowledge graph",
    path: "/api/v1/cidoc/kg/graph/",
    summary:
      "The reviewed public knowledge graph as nodes and edges, typed by ontology class, with provenance for every edge backed by a claim. The museum and the graph view render this.",
    params: [
      { name: "include_lux", type: "none | linked", description: "Also return Yale LUX collection records linked to the graph. Default none." },
      { name: "node_limit", type: "integer", description: "Default 2000, maximum 5000." },
      { name: "edge_limit", type: "integer", description: "Default 3000, maximum 10000." },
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
    notes:
      "Served from a shared cache that is refreshed whenever the graph changes; the X-KG-Cache header says hit, stale (served while it rebuilds) or built. Records judged to be the same subject are merged into one node.",
  },
  {
    id: "neighborhood",
    title: "Neighbourhood",
    path: "/api/v1/cidoc/kg/neighborhood/",
    summary: "Every edge into and out of one resource in the public graph, for expanding a node.",
    params: [
      { name: "uri", type: "string", required: true, description: "The resource IRI (a node id from the graph)." },
      { name: "limit", type: "integer", description: "Default 50, maximum 200." },
      { name: "include_lux", type: "none | linked", description: "Also follow links to Yale LUX records." },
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
      <span className="label-caps text-accent">Developers</span>
      <h1 className="text-display mt-2">Public API</h1>
      <p className="mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
        A read-only JSON API over the published HeritageGraph archive. No key or sign-in is needed.
        Pending, rejected and unpublished records are not returned.
      </p>

      <div className="mt-8 grid gap-4 border bg-surface-low p-5 md:grid-cols-2">
        <div>
          <span className="label-caps text-secondary">Base URL</span>
          <p className="mt-1 break-all font-mono text-sm">{BASE}/</p>
        </div>
        <div>
          <span className="label-caps text-secondary">OpenAPI schema</span>
          <p className="mt-1 break-all font-mono text-sm">
            <a className="text-accent underline underline-offset-2" href={schemaUrl}>
              {schemaUrl}
            </a>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add <span className="font-mono">?format=json</span> for JSON.
          </p>
        </div>
      </div>

      <nav aria-label="Endpoints" className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {endpoints.map((e) => (
          <a key={e.id} href={`#${e.id}`} className="hover:underline">
            {e.title}
          </a>
        ))}
      </nav>

      <div className="mt-8 flex flex-col gap-8">
        {endpoints.map((e) => (
          <EndpointCard key={e.id} endpoint={e} />
        ))}
      </div>
    </div>
  );
}
