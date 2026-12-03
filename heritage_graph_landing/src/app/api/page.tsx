import type { Metadata } from "next";
import { PUBLIC_API_URL } from "@/lib/config";
import { EndpointCard, type Endpoint } from "@/components/api-docs/EndpointCard";

export const metadata: Metadata = {
  title: "API | HeritageGraph",
  description:
    "Public, read-only HeritageGraph API: discovery, search, featured records, records and related records.",
};

const BASE = `${PUBLIC_API_URL}/api/v1/cidoc`;
const CATEGORY_KEYS = "monuments | festivals | deities | persons | guthis | rituals";

const ROW = `{
    "id": "12",
    "resource": "monuments",
    "type": "Monument",
    "name": "...",
    "summary": "...",
    "location_hint": "...",
    "cultural_entity_id": null,
    "status": "accepted",
    "is_published": true,
    "has_media": false
  }`;

const endpoints: Endpoint[] = [
  {
    id: "discovery",
    title: "Discovery",
    path: "/api/v1/cidoc/discovery/",
    summary:
      "Paginated list of published records in one category, with counts for every category. An empty q lists the newest records.",
    params: [
      { name: "type", type: CATEGORY_KEYS, description: "Category to list. Default persons. Unknown values return 400." },
      { name: "q", type: "string", description: "Optional case-insensitive text search." },
      {
        name: "page",
        type: "integer",
        description: "1-based page. Values below 1 become 1; a page past the end returns empty results.",
      },
      { name: "page_size", type: "integer", description: "Rows per page. Default 100, maximum 100." },
    ],
    curl: `curl "${BASE}/discovery/?type=monuments&q=stupa&page=1&page_size=12"`,
    fetch: `const res = await fetch(
  "${BASE}/discovery/?type=monuments&q=stupa&page=1&page_size=12",
);
const data = await res.json();`,
    response: `{
  "q": "stupa",
  "type": "monuments",
  "counts": { "monuments": 0, "festivals": 0, "deities": 0,
              "persons": 0, "guthis": 0, "rituals": 0 },
  "results": [
  ${ROW}
  ],
  "page": 1,
  "page_size": 12,
  "total": 0,
  "total_pages": 1,
  "next": null,
  "previous": null
}`,
    notes:
      "counts reflect the current q across all categories. next and previous are absolute URLs or null.",
  },
  {
    id: "featured",
    title: "Featured",
    path: "/api/v1/cidoc/featured/",
    summary:
      "The most recently added published records, newest first, optionally limited to one category.",
    params: [
      { name: "type", type: CATEGORY_KEYS, description: "Optional category. Default: all categories." },
      { name: "limit", type: "integer", description: "Maximum rows. Default 6, maximum 24." },
    ],
    curl: `curl "${BASE}/featured/?type=festivals&limit=6"`,
    fetch: `const res = await fetch("${BASE}/featured/?type=festivals&limit=6");
const data = await res.json();`,
    response: `{
  "type": "festivals",
  "limit": 6,
  "results": [
  ${ROW}
  ]
}`,
    notes: "type is an empty string when no category was requested.",
  },
  {
    id: "search",
    title: "Search",
    path: "/api/v1/cidoc/search/",
    summary:
      "Cross-model text search. Returns full serialised records grouped by model. Anonymous callers only receive published records.",
    params: [
      { name: "q", type: "string", required: true, description: "Search text. Missing or empty returns 400." },
    ],
    curl: `curl "${BASE}/search/?q=kumari"`,
    fetch: `const res = await fetch("${BASE}/search/?q=kumari");
const groups = await res.json();`,
    response: `{
  "persons": [ { ... } ],
  "locations": [],
  "events": [],
  "traditions": [],
  "deities": [],
  "guthis": [],
  "structures": [],
  "rituals": [],
  "festivals": [],
  "monuments": []
}`,
  },
  {
    id: "record",
    title: "Record",
    path: "/api/v1/cidoc/{resource}/{id}/",
    summary:
      "A single published record. {resource} is the category key returned in each discovery row (monuments, festivals, deities, persons, guthis, rituals) and {id} is the row id.",
    params: [
      { name: "resource", type: CATEGORY_KEYS, required: true, description: "Path segment: category key." },
      { name: "id", type: "string", required: true, description: "Path segment: record id from a discovery row." },
    ],
    curl: `curl "${BASE}/monuments/12/"`,
    fetch: `const res = await fetch("${BASE}/monuments/12/");
if (!res.ok) throw new Error(String(res.status));
const record = await res.json();`,
    response: `{
  "id": 12,
  "name": "...",
  ...  // category-specific fields
}`,
    notes: "Fields differ per category. See the OpenAPI schema for the full list.",
  },
  {
    id: "related",
    title: "Related records",
    path: "/api/v1/cidoc/related/",
    summary:
      "Published records that reference the given record, grouped by referring type. Only published records are returned.",
    params: [
      { name: "domain", type: "string", required: true, description: "Ontology key of the record being viewed." },
      { name: "id", type: "string", required: true, description: "Id of that record." },
      {
        name: "group",
        type: "string",
        description: "Optional ontology key of the referring type, to return one group.",
      },
      { name: "page", type: "integer", description: "Page number applied per group. Default 1." },
      { name: "page_size", type: "integer", description: "Items per group. Default 10, maximum 50." },
    ],
    curl: `curl "${BASE}/related/?domain=deity&id=3"`,
    fetch: `const res = await fetch("${BASE}/related/?domain=deity&id=3");
const related = await res.json();`,
    response: `{
  "domain": "deity",
  "entity_id": "3",
  "page": 1,
  "page_size": 10,
  "group": null,
  "total_related": 0,
  "groups": [
    {
      "domain_key": "...",
      "display_type": "...",
      "count": 0,
      "page": 1,
      "page_size": 10,
      "has_more": false,
      "results": [
        { "id": "...", "domain_key": "...", "name": "...",
          "summary": "...", "display_type": "..." }
      ]
    }
  ]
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
          <a key={e.id} href={`#${e.id}`} className="hover:text-accent">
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
