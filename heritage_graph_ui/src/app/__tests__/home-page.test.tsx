import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
    const layout = readFileSync(path.join(APP_DIR, '(site)', 'layout.tsx'), 'utf8');
    expect(layout.match(/<ChatContextWrapper[\s>]/g)).toHaveLength(1);
    const page = readFileSync(path.join(APP_DIR, '(site)', 'page.tsx'), 'utf8');
    expect(page).not.toMatch(/chat/i);
  });

  it('submits the search form to an existing route', () => {
    expect(routeExists('/heritage-museum')).toBe(true);
  });
});
