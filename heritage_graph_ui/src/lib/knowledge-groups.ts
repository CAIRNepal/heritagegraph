/**
 * Plain-language groups for the ontology's record types.
 *
 * Thirty-odd classes in one alphabetical list read as the data model, not as a
 * way in. These groups are how a visitor thinks about them. A class with no
 * explicit group falls back on its registry `category`. Labels live under
 * `nav.kbGroups.<group>`.
 */

export const KNOWLEDGE_GROUPS = ['places', 'beliefs', 'events', 'people', 'time', 'evidence'] as const;
export type KnowledgeGroup = (typeof KNOWLEDGE_GROUPS)[number];

const BY_KEY: Record<string, KnowledgeGroup> = {
  location: 'places',
  period: 'time',
  calendar: 'time',
};

const BY_CATEGORY: Record<string, KnowledgeGroup> = {
  tangible: 'places',
  conceptual: 'beliefs',
  event: 'events',
  social: 'people',
  kumari: 'people',
  spatiotemporal: 'time',
  provenance: 'evidence',
};

export function knowledgeGroupOf(key: string, category?: string): KnowledgeGroup {
  return BY_KEY[key] ?? BY_CATEGORY[category ?? ''] ?? 'evidence';
}
