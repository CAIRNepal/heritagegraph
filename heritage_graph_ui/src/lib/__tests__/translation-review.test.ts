import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { lengthLooksOff, reviewErrorKey } from '@/lib/translation-review';

describe('reviewErrorKey', () => {
  it('maps the backend refusal codes a reviewer can meet', () => {
    for (const code of ['own_suggestion', 'source_changed', 'not_pending']) {
      expect(reviewErrorKey(new ApiError(409, 'x', { code }))).toBe(code);
    }
  });

  it('falls back to a generic message for anything else', () => {
    expect(reviewErrorKey(new ApiError(500, 'x', { code: 'weird' }))).toBe('generic');
    expect(reviewErrorKey(new ApiError(500, 'x'))).toBe('generic');
    expect(reviewErrorKey(new Error('boom'))).toBe('generic');
  });
});

describe('lengthLooksOff', () => {
  it('flags a translation far shorter or longer than its source, or empty', () => {
    expect(lengthLooksOff('A fairly long sentence about a temple.', 'Tapınak.')).toBe(true);
    expect(lengthLooksOff('Temple', 'x'.repeat(40))).toBe(true);
    expect(lengthLooksOff('Temple', '')).toBe(true);
  });

  it('leaves ordinary lengths alone', () => {
    expect(lengthLooksOff('An old temple in the valley.', 'Vadideki eski bir tapınak.')).toBe(false);
  });
});
