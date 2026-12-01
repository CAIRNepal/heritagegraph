import { describe, expect, it } from 'vitest';

import { landingCategoryHref, landingSearchHref } from '../landing-routes';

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
