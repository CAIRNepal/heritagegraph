import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns: string) => (key: string) => {
    const value = `${ns}.${key}`
      .split('.')
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
    if (typeof value !== 'string') throw new Error(`missing message ${ns}.${key}`);
    return value;
  },
}));

// The page talks to the API through the shared client; stub it so a render
// can never reach the network.
const apiFetchJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({
  apiFetch: vi.fn(async () => {
    throw new Error('unexpected apiFetch');
  }),
  apiFetchJson,
  apiUrl: (p: string) => `http://api.test${p}`,
}));

import { CategoryGridView } from '@/components/landing/CategoryGrid';
import { FeaturedRecordsView } from '@/components/landing/FeaturedRecords';
import { fetchCategoryCounts, fetchFeaturedRecords } from '@/lib/landing-api';
import type { FeaturedRow } from '@/lib/landing-api';

import HomePage from '../(site)/page';

const APP_DIR = path.resolve(__dirname, '..');

/** Does `pathname` resolve to a page.tsx under src/app (route groups and dynamic segments honoured)? */
function routeExists(pathname: string, dir = APP_DIR): boolean {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    if (existsSync(path.join(dir, 'page.tsx'))) return true;
  }
  const [head, ...rest] = segments;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    const sub = path.join(dir, name);
    if (name.startsWith('(') && name.endsWith(')')) {
      if (routeExists(pathname, sub)) return true;
    } else if (head !== undefined && (name === head || (name.startsWith('[') && name.endsWith(']')))) {
      if (rest.length === 0 ? existsSync(path.join(sub, 'page.tsx')) : routeExists('/' + rest.join('/'), sub)) {
        return true;
      }
    }
  }
  return false;
}

describe('/ (landing home)', () => {
  const html = renderToStaticMarkup(<HomePage />);

  it('shows the hero heading', () => {
    expect(html).toContain(en.landingHome.hero.title.replace(/'/g, '&#x27;'));
    expect(html).toMatch(/<h1[\s>]/);
  });

  it('shows a search box', () => {
    expect(html).toContain('role="search"');
    expect(html).toMatch(/<input[^>]+type="search"/);
  });

  it('does not redirect or require a session', () => {
    expect(() => renderToStaticMarkup(<HomePage />)).not.toThrow();
  });

  it('only links to routes that exist in the app', () => {
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (/^(https?:|mailto:|#)/.test(href)) continue;
      expect(routeExists(href.split(/[?#]/)[0]), href).toBe(true);
    }
  });

  it('shows both sections, loading until the API answers', () => {
    expect(html).toContain(en.landingHome.categories.title);
    expect(html).toContain(en.landingHome.featured.title);
    expect(html.match(/aria-busy="true"/g)?.length).toBe(2);
  });

  it('keeps the sections in order: hero, categories, featured', () => {
    const at = (s: string) => html.indexOf(s.replace(/'/g, '&#x27;'));
    expect(at(en.landingHome.hero.title)).toBeLessThan(at(en.landingHome.categories.title));
    expect(at(en.landingHome.categories.title)).toBeLessThan(at(en.landingHome.featured.title));
  });

  it('shows the provenance section with its text from the messages file', () => {
    const p = en.landingHome.provenance;
    expect(html).toContain(p.title);
    for (const step of Object.values(p.steps)) {
      expect(html).toContain(step.title);
      expect(html).toContain(step.body);
    }
  });

  it('shows the contribute callout with a CTA to the existing contribute flow', () => {
    const c = en.landingHome.contribute;
    expect(html).toContain(c.title);
    const cta = html.match(new RegExp(`<a[^>]*href="([^"]+)"[^>]*>${c.cta}</a>`));
    expect(cta, 'contribute CTA link').not.toBeNull();
    expect(cta![1]).toBe('/contribute');
    // /contribute is gated client-side by RequireAuth, which sends signed-out users to Google sign-in.
    expect(routeExists('/contribute')).toBe(true);
  });

  it('places provenance and contribute after the hero', () => {
    const order = [en.landingHome.hero.title.replace(/'/g, '&#x27;'), en.landingHome.provenance.title, en.landingHome.contribute.title]
      .map((t) => html.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('adds no chat widget of its own; the shared layout provides the single assistant', () => {
    expect(html.toLowerCase()).not.toContain('chat');
    const layout = readFileSync(path.join(APP_DIR, 'layout.tsx'), 'utf8');
    expect(layout.match(/<ChatContextWrapper[\s>]/g)).toHaveLength(1);
    // Group layouts must not mount their own: that remounts the panel on navigation.
    for (const group of ['(site)', '(dashboard)']) {
      expect(readFileSync(path.join(APP_DIR, group, 'layout.tsx'), 'utf8')).not.toContain('ChatContextWrapper');
    }
    const page = readFileSync(path.join(APP_DIR, '(site)', 'page.tsx'), 'utf8');
    expect(page).not.toMatch(/chat/i);
  });

  it('submits the search form to an existing route', () => {
    expect(routeExists('/heritage-museum')).toBe(true);
  });
});

const hrefsOf = (markup: string) => [...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

function expectLinksResolve(markup: string) {
  const hrefs = hrefsOf(markup);
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) {
    expect(href).not.toMatch(/^\/(explore|view)(\/|$)/);
    expect(routeExists(href.split(/[?#]/)[0]), href).toBe(true);
  }
}

describe('category grid', () => {
  const counts = { monuments: 1234, festivals: 5, deities: 0, persons: 7, guthis: 8, rituals: 9 };

  it('shows each category with its count, linked through the mapping', () => {
    const markup = renderToStaticMarkup(<CategoryGridView state={{ status: 'ready', data: counts }} />);
    expect(markup).toContain(en.landingHome.categories.items.monuments);
    expect(markup).toContain('1,234');
    expect(hrefsOf(markup)).toContain('/heritage-museum?kind=tangible');
    expectLinksResolve(markup);
  });

  it('shows a skeleton while loading', () => {
    expect(renderToStaticMarkup(<CategoryGridView state={{ status: 'loading' }} />)).toContain('aria-busy="true"');
  });

  it('shows an alert with a way on when the API fails', () => {
    const markup = renderToStaticMarkup(<CategoryGridView state={{ status: 'error' }} />);
    expect(markup).toContain('role="alert"');
    expect(markup).toContain(en.landingHome.categories.loadError);
    expectLinksResolve(markup);
  });

  it('reads counts from the public catalog through the API client', async () => {
    apiFetchJson.mockResolvedValueOnce({ counts, results: [] });
    await expect(fetchCategoryCounts()).resolves.toEqual(counts);
    expect(String(apiFetchJson.mock.calls.at(-1)?.[0])).toMatch(
      /^http:\/\/api\.test\/api\/v1\/cidoc\/public\/records\/\?page_size=1$/,
    );
  });
});

describe('featured records', () => {
  const rows: FeaturedRow[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      resource: 'monuments',
      type: 'Monument',
      name: 'Patan Durbar Square',
      summary: 'A royal palace complex.',
      location_hint: 'Lalitpur',
    },
    { id: '22', resource: 'rituals', type: 'RitualEvent', name: 'Kumari Puja', summary: '', location_hint: '' },
  ];

  it('shows each record linked to its record page', () => {
    const markup = renderToStaticMarkup(<FeaturedRecordsView state={{ status: 'ready', data: rows }} />);
    expect(markup).toContain('Patan Durbar Square');
    expect(markup).toContain('A royal palace complex.');
    expect(hrefsOf(markup)).toContain('/records/monument/11111111-1111-1111-1111-111111111111');
    expect(hrefsOf(markup)).toContain('/records/ritual/22');
    expect(hrefsOf(markup)).toContain('/heritage-museum');
    expectLinksResolve(markup);
  });

  it('shows a skeleton while loading', () => {
    expect(renderToStaticMarkup(<FeaturedRecordsView state={{ status: 'loading' }} />)).toContain('aria-busy="true"');
  });

  it('shows an empty state with a way on', () => {
    const markup = renderToStaticMarkup(<FeaturedRecordsView state={{ status: 'ready', data: [] }} />);
    expect(markup).toContain(en.landingHome.featured.empty);
    expectLinksResolve(markup);
  });

  it('shows an alert when the API fails', () => {
    const markup = renderToStaticMarkup(<FeaturedRecordsView state={{ status: 'error' }} />);
    expect(markup).toContain('role="alert"');
    expect(markup).toContain(en.landingHome.featured.loadError);
  });

  it('reads featured rows from the public catalog, addressed by their own row', async () => {
    apiFetchJson.mockResolvedValueOnce({
      results: [
        {
          id: 'Q1062530',
          ref: 'hg-structure-12',
          category: 'monuments',
          kind: 'structure',
          class_label: 'Architectural structure',
          name: 'Patan Durbar Square',
          summary: 'A royal palace complex.',
          type: '',
          location: 'Lalitpur',
        },
      ],
    });
    await expect(fetchFeaturedRecords()).resolves.toEqual([
      {
        id: '12',
        resource: 'monuments',
        segment: 'structure',
        type: 'Architectural structure',
        name: 'Patan Durbar Square',
        summary: 'A royal palace complex.',
        location_hint: 'Lalitpur',
      },
    ]);
    expect(String(apiFetchJson.mock.calls.at(-1)?.[0])).toMatch(
      /^http:\/\/api\.test\/api\/v1\/cidoc\/public\/records\/\?page_size=6&sort=name&has_image=1$/,
    );
  });
});
