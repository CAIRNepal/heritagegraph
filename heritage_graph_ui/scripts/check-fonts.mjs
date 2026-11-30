#!/usr/bin/env node
/**
 * Built-output font check. Run after `next build` (and `next start`, or pass a
 * base URL): fetches a rendered page, reads the stylesheets it links and
 * verifies that the font-family chain resolves for body, headings and
 * :lang(ne):
 *   - every next/font variable (--font-inter, ...) is defined by a class that
 *     is on <html>, i.e. an ancestor of :root's own declarations' consumers;
 *   - :root maps --font-sans / --font-serif onto them with real fallbacks;
 *   - body uses font-sans and the Nepali rule rebinds the tokens on the root.
 *
 * Usage: node scripts/check-fonts.mjs [baseUrl=http://127.0.0.1:3000] [path=/privacy]
 */
const base = process.argv[2] || 'http://127.0.0.1:3000';
const path = process.argv[3] || '/privacy';
const fail = (m) => { console.error(`FAIL ${m}`); process.exitCode = 1; };
const ok = (m) => console.log(`PASS ${m}`);

const html = await (await fetch(base + path)).text();
const htmlTag = html.match(/<html[^>]*>/)?.[0] ?? '';
const bodyTag = html.match(/<body[^>]*>/)?.[0] ?? '';
const htmlClasses = (htmlTag.match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean);
const bodyClasses = (bodyTag.match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean);

const hrefs = [...html.matchAll(/href="(\/_next\/static\/css\/[^"]+\.css)"/g)].map((m) => m[1]);
let css = '';
for (const h of hrefs) css += (await (await fetch(base + h)).text()) + '\n';

for (const v of ['--font-inter', '--font-newsreader', '--font-geist-mono', '--font-devanagari', '--font-devanagari-serif']) {
  const rule = [...css.matchAll(/\.(__variable_[\w]+)\{([^}]*)\}/g)].find((m) => m[2].includes(`${v}:`));
  if (!rule) { fail(`${v} is not defined by any next/font class`); continue; }
  if (htmlClasses.includes(rule[1])) ok(`${v} defined by .${rule[1]} which is on <html>`);
  else fail(`${v} class .${rule[1]} is not on <html> (html classes: ${htmlClasses.join(' ')})`);
  if (bodyClasses.includes(rule[1])) fail(`${v} class is on <body> only-descendant scope`);
}

const root = css.match(/:root\{[^}]*\}/g)?.find((r) => r.includes('--font-sans:var(--font-inter)')) ?? '';
/--font-sans:var\(--font-inter\),ui-sans-serif,system-ui,sans-serif/.test(root)
  ? ok(':root --font-sans = var(--font-inter), ui-sans-serif, system-ui, sans-serif')
  : fail(`:root --font-sans chain wrong: ${root.slice(0, 200)}`);
/--font-serif:var\(--font-newsreader\),ui-serif,Georgia,serif/.test(root)
  ? ok(':root --font-serif = var(--font-newsreader), ui-serif, Georgia, serif')
  : fail(':root --font-serif chain wrong');
/--font-mono:var\(--font-geist-mono\)/.test(root) ? ok(':root --font-mono = var(--font-geist-mono), ...') : fail(':root --font-mono chain wrong');

/body\{[^}]*font-family:var\(--font-sans\)/.test(css) || /\.font-sans\{[^}]*font-family:var\(--font-sans\)/.test(css)
  ? ok('font-sans utility resolves to var(--font-sans)')
  : fail('font-sans utility does not use var(--font-sans)');
bodyClasses.includes('font-sans') ? ok('<body> carries font-sans') : fail('<body> is missing font-sans');

const ne = css.match(/:root:lang\(ne\)\{[^}]*\}/)?.[0] ?? '';
/--font-sans:var\(--font-devanagari\),var\(--font-inter\)/.test(ne) && /--font-serif:var\(--font-devanagari-serif\),var\(--font-newsreader\)/.test(ne)
  ? ok(':root:lang(ne) rebinds --font-sans/--font-serif to the Devanagari faces (specificity 0,2,0 > :root 0,1,0)')
  : fail(`:root:lang(ne) rule missing or wrong: ${ne}`);
if (/body:lang\(ne\)/.test(css)) fail('stale body:lang(ne) rule still present');
