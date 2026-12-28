import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import { nextUnweighed } from '../case-assess';
import { CaseView } from '../case-investigation';
import type { CaseFile } from '@/lib/cases/api';

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));

const file: CaseFile = {
  slug: 'tiny',
  status: 'in_review',
  title: 'Tiny case',
  date_label: '1846',
  place: 'Kathmandu',
  summary: 'Summary',
  question: 'Question?',
  sources: [
    { id: 'a', title: 'Book A', author: 'Author A', year: '1880', access: 'direct', standpoint: 'x', caution: 'y', url: 'https://example.org/a' },
    { id: 'b', title: 'Letter B', author: 'Author B', year: '1846', access: 'reported', via: 'a', standpoint: 'x', caution: 'y' },
  ],
  people: [{ id: 'p', name: 'Person', role: 'Role', outcome: 'Outcome', citations: [{ source: 'a', locator: 'p. 1' }] }],
  sequence: [{ when: 'Night', text: 'Something', citations: [{ source: 'a', locator: 'p. 2' }] }],
  claims: [
    {
      id: 'c',
      text: 'The claim',
      assessment: 'contested',
      reason: 'The hidden reason',
      accounts: [
        { source: 'a', stance: 'supports', locator: 'p. 3', says: 'Yes' },
        { source: 'b', stance: 'contradicts', locator: 'in A, p. 4', says: 'No' },
      ],
    },
  ],
  conclusion: [{ text: 'The conclusion', citations: [{ source: 'a', locator: 'p. 5' }] }],
};

const render = (stage: 'explore' | 'compare' | 'assess', over: Partial<CaseFile> = {}) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages } as never,
      createElement(CaseView, { file: { ...file, ...over }, initialStage: stage }),
    ),
  );

describe('CaseView', () => {
  it('cites the source of each step and person', () => {
    const html = render('explore');
    expect(html).toContain('Author A, p. 1');
    expect(html).toContain('Author A, p. 2');
  });

  it('says when a source is only known through another', () => {
    expect(render('compare')).toContain('Known here only through Author A.');
  });

  it('keeps the verdict and the conclusion back until the reader has chosen', () => {
    const html = render('assess');
    expect(html).toContain('Supports');
    expect(html).toContain('Disagrees');
    expect(html).not.toContain('The hidden reason');
    expect(html).not.toContain('The conclusion');
  });

  it('marks a case in review, and only that', () => {
    expect(render('explore')).toContain(messages.cases.inReviewNote);
    expect(render('explore', { status: 'published' })).not.toContain(messages.cases.inReviewNote);
  });

  it('shows one claim at a time and lists the rest', () => {
    const second = { ...file.claims[0], id: 'd', text: 'Another claim', accounts: [{ source: 'a', stance: 'supports' as const, locator: 'p. 9', says: 'Later words' }] };
    const html = render('assess', { claims: [file.claims[0], second] });
    expect(html).toContain('Claim 1 of 2');
    expect(html).toContain('Another claim');
    expect(html).not.toContain('Later words');
  });

  it('moves on to the next claim without a choice, then to none', () => {
    const claims = ['a', 'b', 'c'].map((id) => ({ ...file.claims[0], id }));
    expect(nextUnweighed(claims, { b: 'weak' }, 'a')?.id).toBe('c');
    expect(nextUnweighed(claims, { c: 'weak' }, 'c')?.id).toBe('a');
    expect(nextUnweighed(claims, { a: 'weak', b: 'weak', c: 'weak' }, 'c')).toBeUndefined();
  });
});
