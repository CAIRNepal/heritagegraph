import { describe, expect, it } from 'vitest';

import {
  LANDING_CATEGORIES,
  landingCategoryHref,
  landingRecordHref,
  landingSearchHref,
  landingViewAllHref,
} from '../landing-routes';

describe('landingCategoryHref', () => {
  it.each([
    ['monuments', '/heritage-museum?kind=tangible'],
    ['festivals', '/heritage-museum?kind=event'],
    ['deities', '/heritage-museum?kind=conceptual'],
    ['persons', '/heritage-museum?kind=actor'],
    ['guthis', '/heritage-museum?kind=actor'],
    ['rituals', '/heritage-museum?kind=conceptual'],
  ])('sends the %s category to %s', (slug, href) => {
    expect(landingCategoryHref(slug)).toBe(href);
  });

  it('falls back to the museum root for an unknown slug', () => {
    expect(landingCategoryHref('nonsense')).toBe('/heritage-museum');
  });
});

describe('landingSearchHref', () => {
  it('sends a trimmed query to the museum', () => {
    expect(landingSearchHref('  Patan  ')).toBe('/heritage-museum?q=Patan');
  });

  it('encodes special characters', () => {
    expect(landingSearchHref('a b&c')).toBe('/heritage-museum?q=a+b%26c');
  });

  it('goes to the museum root for an empty query', () => {
    expect(landingSearchHref('   ')).toBe('/heritage-museum');
  });
});

describe('LANDING_CATEGORIES', () => {
  it('lists the six landing categories in display order', () => {
    expect([...LANDING_CATEGORIES]).toEqual([
      'monuments',
      'festivals',
      'deities',
      'persons',
      'guthis',
      'rituals',
    ]);
  });
});

describe('landingRecordHref', () => {
  it.each([
    ['monuments', '/records/monument/42'],
    ['festivals', '/records/festival/42'],
    ['deities', '/records/deity/42'],
    ['persons', '/records/person/42'],
    ['guthis', '/records/guthi/42'],
    ['rituals', '/records/ritual/42'],
  ])('sends a %s record to %s', (resource, href) => {
    expect(landingRecordHref(resource, '42')).toBe(href);
  });

  it('encodes the record id', () => {
    expect(landingRecordHref('monuments', 'a/b')).toBe('/records/monument/a%2Fb');
  });

  it('falls back to the museum root for an unknown resource', () => {
    expect(landingRecordHref('nonsense', '1')).toBe('/heritage-museum');
  });

  it("prefers the record's own segment over its category", () => {
    expect(landingRecordHref('monuments', '12', 'structure')).toBe('/records/structure/12');
    expect(landingRecordHref('monuments', '12', 'bad/seg')).toBe('/records/monument/12');
  });
});

describe('landingViewAllHref', () => {
  it('goes to the museum root', () => {
    expect(landingViewAllHref()).toBe('/heritage-museum');
  });
});
