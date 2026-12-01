import { generatedOntologyRegistry } from "./registry.generated";

/** One compiled hop of a pagemap path (CRM step bound to a table + ORM relation). */
export interface PagemapStep {
  from: string;
  crm: string;
  to: string;
  toCrm: string;
  relation: string;
  direction: "forward" | "reverse";
  table: string;
  model: string;
}

/** A carousel path compiled to join/prefetch chains with a fixed query bound. */
export interface PagemapCarousel {
  key: string;
  title: string;
  role: string;
  limit?: number;
  path: string;
  /** Registry key of the class the carousel lists. */
  target: string;
  steps: PagemapStep[];
  select_related: string[];
  prefetch_related: string[];
  max_queries: number;
}

export interface PagemapDomain {
  header: { title: string; chips: string[] };
  facts: { label: string; field: string }[];
  carousels: PagemapCarousel[];
  media: { kinds: string[] };
  story: { field: string } | null;
  sources: { field: string } | null;
}

export interface Pagemap {
  version: number;
  domains: Record<string, PagemapDomain>;
}

/** Compiled pagemap from tools/ui-pagemap.yaml (generated; see ONTOLOGY_PIPELINE.md). */
export function getPagemap(): Pagemap {
  const raw = (generatedOntologyRegistry as unknown as { pagemap?: Pagemap }).pagemap;
  return raw ?? { version: 1, domains: {} };
}

export function getPagemapDomain(registryKey: string): PagemapDomain | undefined {
  return getPagemap().domains[registryKey];
}
