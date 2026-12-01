import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import curated from '@/data/heritage-demo.json';
import { GET } from '@/app/api/heritage-demo/route';
import { buildKgExtension } from '@/lib/heritage-museum/kg-extension';
import type { KgGraphResponse } from '@/lib/kg-graph';

// Synthetic fixtures only: the names, IRIs and photographs below are invented.
const PLACE = 'http://www.cidoc-crm.org/cidoc-crm/E53_Place';
const SYNTH = (n: number) => `https://example.test/resource/synthetic-${n}`;

function node(n: number, extra: Record<string, unknown> = {}) {
  return {
    id: SYNTH(n),
    types: [PLACE],
    label: `Synthetic Place ${n}`,
    comment: null,
    lat: null,
    long: null,
    ...extra,
  };
}

const credit = { license: 'CC BY-SA 4.0', descriptionUrl: 'https://commons.wikimedia.org/wiki/File:Synthetic.jpg' };

function kgFixture(): KgGraphResponse {
  return {
    graph: 'https://example.test/graph/public',
    nodes: [
      node(1, {
        imageUrl: 'https://example.test/synthetic-1.jpg',
        images: ['https://example.test/synthetic-1.jpg'],
        imageCredits: { 'https://example.test/synthetic-1.jpg': credit },
        comment: 'Cited description.',
        recordSource: { citation: 'Synthetic source' },
        lat: '27.7',
        long: '85.3',
        coordinateSource: 'record',
      }),
      node(2),
    ],
    edges: [
      { source: SYNTH(1), target: SYNTH(2), predicate: 'x', predicateLocal: 'related_to', predicateLabel: 'related to' },
    ],
    counts: { nodes: 2, edges: 1 },
  } as unknown as KgGraphResponse;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildKgExtension (synthetic graph)', () => {
  const ext = buildKgExtension(kgFixture(), curated['@graph'] as never);
  const byId = new Map(ext['@graph'].map((r) => [r['@id'], r]));

  it('keeps a photographed record and the record it links to', () => {
    expect([...byId.keys()].sort()).toEqual([SYNTH(1), SYNTH(2)]);
  });

  it('keeps only sourced text, credited photos and own coordinates', () => {
    const r = byId.get(SYNTH(1))!;
    expect(r.storyText).toBe('');
    expect(r.description).toBe('Cited description.');
    expect(r.imageCredits?.['https://example.test/synthetic-1.jpg']?.license).toBe('CC BY-SA 4.0');
    expect(r.lat).toBe('27.7');
    expect(byId.get(SYNTH(2))!.description).toBe('');
  });

  it('never carries inherited coordinates or an uncredited photograph', () => {
    const kg = kgFixture();
    Object.assign(kg.nodes[0], { coordinateSource: 'inherited', images: ['https://example.test/uncredited.jpg'], imageCredits: {} });
    const r = buildKgExtension(kg, []);
    const rec = r['@graph'].find((n) => n['@id'] === SYNTH(1))!;
    expect(rec.lat).toBeUndefined();
    expect(rec.images ?? []).toEqual([]);
  });

  it('only links to records it returns or to curated originals', () => {
    const ids = new Set([...byId.keys(), ...curated['@graph'].map((n) => n['@id'])]);
    for (const r of ext['@graph']) for (const rel of r.kgRelations) expect(ids.has(rel.target)).toBe(true);
  });

  it('states in its provenance that it was fetched live, not frozen', () => {
    expect(ext._provenance.source).toMatch(/fetched live/);
    expect(JSON.stringify(ext._provenance)).not.toMatch(/frozen from/i);
  });
});

describe('/api/heritage-demo route', () => {
  it('serves the curated corpus plus exactly what the backend returned', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => kgFixture() });
    vi.stubGlobal('fetch', fetchMock);
    const body = await (await GET()).json();
    const ids = body['@graph'].map((n: { '@id': string }) => n['@id']);
    expect(ids.filter((id: string) => id.startsWith('https://example.test/')).sort()).toEqual([SYNTH(1), SYNTH(2)]);
    expect(body['@graph'].length).toBe(curated['@graph'].length + 2);
    expect(body._provenance.extension.records).toBe(2);
  });

  it('asks the backend uncached for the reviewed scope', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => kgFixture() });
    vi.stubGlobal('fetch', fetchMock);
    await GET();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/cidoc/kg/graph/?scope=reviewed');
    expect(init.cache).toBe('no-store');
  });

  it('a record the backend stops returning disappears on the next request', async () => {
    const withBoth = kgFixture();
    const without = { ...kgFixture(), nodes: [], edges: [] } as unknown as KgGraphResponse;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => withBoth })
      .mockResolvedValueOnce({ ok: true, json: async () => without });
    vi.stubGlobal('fetch', fetchMock);
    const first = await (await GET()).json();
    const second = await (await GET()).json();
    expect(first['@graph'].length).toBe(curated['@graph'].length + 2);
    expect(second['@graph'].length).toBe(curated['@graph'].length);
  });

  it.each([
    ['a backend error status', () => vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })],
    ['an unreachable backend', () => vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))],
    ['a malformed body', () => vi.fn().mockResolvedValue({ ok: true, json: async () => ({ nope: true }) })],
  ])('degrades to the curated corpus on %s', async (_label, make) => {
    vi.stubGlobal('fetch', make());
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body['@graph'].length).toBe(curated['@graph'].length);
    expect(body._provenance.extension).toBeNull();
  });
});

describe('no record-level snapshot ships with the frontend', () => {
  const root = path.resolve(__dirname, '../../..');

  it('has no frozen knowledge-graph extension file', () => {
    expect(existsSync(path.join(root, 'src/data/heritage-demo-kg.json'))).toBe(false);
    const dataFiles = readdirSync(path.join(root, 'src/data'));
    expect(dataFiles.filter((f) => /demo-kg|kg-extension/i.test(f))).toEqual([]);
  });

  it('has no freeze/check scripts for it and no import of it', () => {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(Object.keys(pkg.scripts)).not.toContain('freeze:kg');
    expect(Object.keys(pkg.scripts)).not.toContain('check:kg');
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = path.join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
      });
    for (const file of walk(path.join(root, 'src'))) {
      if (file.endsWith('heritage-demo-live-extension.test.ts')) continue;
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/heritage-demo-kg/);
    }
  });
});
