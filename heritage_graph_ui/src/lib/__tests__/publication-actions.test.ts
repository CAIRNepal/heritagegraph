import { describe, expect, it } from 'vitest';
import {
  publicationActions,
  publicationSummary,
  type PublicationInfo,
} from '@/lib/publication-actions';

const info = (over: Partial<PublicationInfo> = {}): PublicationInfo => ({
  visibility: 'private',
  visibility_review_needed: false,
  is_public: false,
  blockers: [],
  set_visibility_path: '/cidoc/locations/1/set-visibility/',
  ...over,
});

const byTarget = (i: PublicationInfo) =>
  Object.fromEntries(publicationActions(i).map((a) => [a.target, a]));

describe('publicationActions', () => {
  it('offers Publish, Restrict and nothing redundant for a private, accepted record', () => {
    const a = byTarget(info());
    expect(Object.keys(a).sort()).toEqual(['public', 'restricted']);
    expect(a.public).toMatchObject({ label: 'Publish', enabled: true, blockedBy: [] });
  });

  it('disables Publish and surfaces the server blockers instead of deciding itself', () => {
    const blockers = ['The record has not been accepted by a reviewer.'];
    const a = byTarget(info({ blockers }));
    expect(a.public.enabled).toBe(false);
    expect(a.public.blockedBy).toEqual(blockers);
  });

  it('never blocks keeping a record private or restricted (accept without publishing)', () => {
    const a = byTarget(info({ blockers: ['not accepted'] }));
    expect(a.restricted.enabled).toBe(true);
  });

  it('offers Unpublish for a public record, through the same actions', () => {
    const a = byTarget(info({ visibility: 'public', is_public: true }));
    expect(a.public).toBeUndefined();
    expect(a.private).toMatchObject({
      label: 'Unpublish (make private)',
      variant: 'destructive',
      enabled: true,
    });
    expect(a.restricted.label).toBe('Unpublish (restrict)');
  });

  it('offers a reviewer a way to confirm a backfilled public record', () => {
    const flagged = publicationActions(
      info({ visibility: 'public', is_public: true, visibility_review_needed: true }),
    );
    expect(flagged.map((a) => a.label)).toContain('Confirm public');
    const plain = publicationActions(info({ visibility: 'public', is_public: true }));
    expect(plain.map((a) => a.label)).not.toContain('Confirm public');
  });

  it('offers a way back to private from restricted', () => {
    const a = byTarget(info({ visibility: 'restricted' }));
    expect(a.private.label).toBe('Make private');
    expect(a.public.label).toBe('Publish');
  });
});

describe('publicationSummary', () => {
  it('says when a record is really public', () => {
    expect(publicationSummary(info({ visibility: 'public', is_public: true }))).toMatch(/^Public/);
  });

  it('does not claim "public" for a record marked public but still blocked', () => {
    const s = publicationSummary(
      info({ visibility: 'public', is_public: false, blockers: ['Its access tier does not allow public release.'] }),
    );
    expect(s).toMatch(/not served yet/);
    expect(s).toMatch(/access tier/);
  });

  it('describes private and restricted records', () => {
    expect(publicationSummary(info())).toMatch(/^Private/);
    expect(publicationSummary(info({ visibility: 'restricted' }))).toMatch(/^Restricted/);
  });
});
