import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const app = path.resolve(__dirname, '../../app');
const layout = readFileSync(path.join(app, 'layout.tsx'), 'utf8');
const css = readFileSync(path.join(app, 'globals.css'), 'utf8');

const declared = [...layout.matchAll(/variable:\s*'(--[\w-]+)'/g)].map((m) => m[1]);

describe('next/font wiring', () => {
  it('declares the expected font variables', () => {
    expect(declared.sort()).toEqual(
      ['--font-devanagari', '--font-devanagari-serif', '--font-geist-mono', '--font-inter', '--font-newsreader'].sort(),
    );
  });

  it('puts every font variable class on <html>, where :root can resolve it', () => {
    const html = layout.match(/<html\s[\s\S]*?<body/)![0];
    for (const id of ['inter', 'newsreader', 'geistMono', 'notoSansDevanagari', 'notoSerifDevanagari']) {
      expect(html).toContain(`\${${id}.variable}`);
    }
    const body = layout.match(/<body\s[\s\S]*?<NextIntl/)![0];
    expect(body).not.toContain('.variable');
  });

  it('only references font variables that next/font declares (or tokens it defines)', () => {
    const own = new Set(['--font-sans', '--font-serif', '--font-mono', ...declared]);
    const refs = [...css.matchAll(/var\((--font-[\w-]+)/g)].map((m) => m[1]);
    for (const r of refs) expect(own.has(r), r).toBe(true);
  });

  it('gives :root real fallbacks and rebinds for Nepali on the root element', () => {
    expect(css).toMatch(/--font-sans:\s*var\(--font-inter\),\s*ui-sans-serif,\s*system-ui,\s*sans-serif/);
    expect(css).toMatch(/--font-serif:\s*var\(--font-newsreader\),\s*ui-serif,\s*Georgia,\s*serif/);
    expect(css).toMatch(/:root:lang\(ne\)\s*\{/);
    expect(css).not.toMatch(/body:lang\(ne\)/);
  });
});
