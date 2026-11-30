#!/usr/bin/env node
/**
 * Static font wiring check (no build needed). Verifies that:
 *  - layout.tsx declares the expected next/font variables and puts every
 *    variable class on <html> (not <body>), so :root token declarations resolve;
 *  - globals.css gives :root real fallbacks and rebinds for Nepali on :root;
 *  - globals.css only references font variables that exist.
 * The built-output equivalent is scripts/check-fonts.mjs.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const app = path.resolve(process.cwd(), 'src/app');
const layout = readFileSync(path.join(app, 'layout.tsx'), 'utf8');
const css = readFileSync(path.join(app, 'globals.css'), 'utf8');
let failed = false;
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`);
  if (!cond) failed = true;
};

const declared = [...layout.matchAll(/variable:\s*'(--[\w-]+)'/g)].map((m) => m[1]).sort();
const expected = ['--font-devanagari', '--font-devanagari-serif', '--font-geist-mono', '--font-inter', '--font-newsreader'];
check(JSON.stringify(declared) === JSON.stringify(expected), `declares ${expected.join(', ')}`);

const html = layout.match(/<html\s[\s\S]*?<body/)?.[0] ?? '';
const body = layout.match(/<body\s[\s\S]*?<NextIntl/)?.[0] ?? '';
for (const id of ['inter', 'newsreader', 'geistMono', 'notoSansDevanagari', 'notoSerifDevanagari']) {
  check(html.includes(`\${${id}.variable}`), `${id}.variable is on <html>`);
}
check(!body.includes('.variable'), 'no font variable class on <body>');

const own = new Set(['--font-sans', '--font-serif', '--font-mono', ...declared]);
const refs = [...css.matchAll(/var\((--font-[\w-]+)/g)].map((m) => m[1]);
check(refs.every((r) => own.has(r)), 'globals.css references only defined font variables');

check(/--font-sans:\s*var\(--font-inter\),\s*ui-sans-serif,\s*system-ui,\s*sans-serif/.test(css), ':root --font-sans chain has real fallbacks');
check(/--font-serif:\s*var\(--font-newsreader\),\s*ui-serif,\s*Georgia,\s*serif/.test(css), ':root --font-serif chain has real fallbacks');
check(/:root:lang\(ne\)\s*\{/.test(css), 'Nepali rebinding is on :root:lang(ne)');
check(!/body:lang\(ne\)/.test(css), 'no stale body:lang(ne) rule');
process.exit(failed ? 1 : 0);
