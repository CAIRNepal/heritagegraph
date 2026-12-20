import { describe, expect, it } from 'vitest';

import { buildDeepLink, parseDeepLink } from '../deep-link';

describe('deep links', () => {
  it('reads 1-based ch and s as 0-based positions', () => {
    expect(parseDeepLink({ ch: '2', s: '4' })).toEqual({ chapter: 1, sentence: 3, autoplay: false });
  });
  it('falls back to the start for missing or bad values', () => {
    for (const bad of [undefined, '', '0', '-3', 'x', '1.5', '999999']) {
      expect(parseDeepLink({ ch: bad, s: bad })).toEqual({ chapter: 0, sentence: 0, autoplay: false });
    }
  });
  it('takes the first of a repeated parameter and reads autoplay', () => {
    expect(parseDeepLink({ ch: ['3', '5'], autoplay: '1' })).toEqual({ chapter: 2, sentence: 0, autoplay: true });
  });
  it('round-trips', () => {
    expect(buildDeepLink('nyatapola-temple', 1, 3)).toBe('/stories/nyatapola-temple?ch=2&s=4');
    const q = new URL(`http://x${buildDeepLink('a-b', 4, 0)}`).searchParams;
    expect(parseDeepLink({ ch: q.get('ch') ?? undefined, s: q.get('s') ?? undefined })).toMatchObject({ chapter: 4, sentence: 0 });
  });
});
