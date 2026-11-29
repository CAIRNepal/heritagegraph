import { describe, expect, it } from 'vitest';

import { featuredRecord } from '@/lib/unesco/featured-record';

describe('featuredRecord', () => {
  it('resolves the front-page record from the corpus, with its own citation', () => {
    const r = featuredRecord();
    expect(r).not.toBeNull();
    expect(r!.label).toBe('Akash Bhairav (temple)');
    expect(r!.citation).toMatch(/^Wikidata Q4700324 /);
    expect(r!.links.map((l) => l.relation).sort()).toEqual([
      'dedicatedTo',
      'location',
      'tradition',
    ]);
  });

  it('serves the photograph from a host next/image allows, and keeps its credit', () => {
    const r = featuredRecord()!;
    expect(r.image?.url).toMatch(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//);
    expect(r.image?.credit?.license).toBe('CC BY-SA 4.0');
  });

  it('returns null rather than inventing a record', () => {
    expect(featuredRecord('https://cair-nepal.org/heritagegraph/resource/structure/0')).toBeNull();
  });
});
