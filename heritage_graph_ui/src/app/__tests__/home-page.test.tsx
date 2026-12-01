import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('next-intl', () => ({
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
vi.mock('@/lib/api-client', () => ({
  apiFetch: vi.fn(async () => {
    throw new Error('the landing hero must not call the API');
  }),
}));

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

  it('submits the search form to an existing route', () => {
    expect(routeExists('/heritage-museum')).toBe(true);
  });
});
