#!/usr/bin/env node
/**
 * WCAG contrast check for the design tokens in src/app/globals.css.
 *
 * Dependency-free. Parses the CSS custom properties out of the stylesheet,
 * resolves `var(--x)` aliases, and checks each listed foreground/background
 * pair against WCAG 2.x AA: 4.5:1 for text, 3:1 for large text and UI marks
 * (focus rings, input borders, chart/medal marks).
 *
 * Exits 1 if any pair fails or a token is missing/unparseable.
 *
 * Adding a theme (e.g. dark mode): add an entry to THEMES with the selectors
 * that define it (later selectors override earlier ones, on top of the light
 * theme) and its pairs. A theme with an empty pair list is skipped.
 *
 * Deliberately not checked: --border / --sidebar-border (decorative hairlines,
 * not required to reach 3:1; interactive input edges use --input, which is).
 * Data colours (graph node palette, atlas era vars) are out of scope.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const CSS_PATH = resolve(here, '../src/app/globals.css');

const TEXT = 4.5;
const UI = 3;

/** [foreground token, background token, minimum ratio, note] */
const SEMANTIC_PAIRS = [
  // Body text on every surface
  ['foreground', 'background', TEXT],
  ['foreground', 'card', TEXT],
  ['card-foreground', 'card', TEXT],
  ['popover-foreground', 'popover', TEXT],
  ['muted-foreground', 'background', TEXT],
  ['muted-foreground', 'card', TEXT],
  ['muted-foreground', 'muted', TEXT],
  ['secondary-foreground', 'secondary', TEXT],
  ['accent-foreground', 'accent', TEXT],
  ['foreground', 'accent', TEXT],
  // Brand accent: filled buttons and accent-coloured text/links
  ['primary-foreground', 'primary', TEXT],
  ['primary', 'background', TEXT],
  ['primary', 'card', TEXT],
  ['primary', 'muted', TEXT],
  ['destructive-foreground', 'destructive', TEXT],
  ['destructive', 'background', TEXT],
  ['destructive', 'card', TEXT],
  // Hero gradient carries white text across both stops
  ['hero-foreground', 'hero-from', TEXT],
  ['hero-foreground', 'hero-to', TEXT],
  // Sidebar
  ['sidebar-foreground', 'sidebar', TEXT],
  ['muted-foreground', 'sidebar', TEXT],
  ['sidebar-primary-foreground', 'sidebar-primary', TEXT],
  ['sidebar-accent-foreground', 'sidebar-accent', TEXT],
  // Status
  ['success', 'background', TEXT],
  ['success', 'card', TEXT],
  ['success-foreground', 'success', TEXT],
  ['warning', 'background', TEXT],
  ['warning', 'card', TEXT],
  ['warning-strong', 'background', TEXT],
  ['warning-on-soft', 'warning-soft', TEXT],
  // Medals: text on the soft tint, solid mark against the card
  ['medal-gold-on-soft', 'medal-gold-soft', TEXT],
  ['medal-silver-on-soft', 'medal-silver-soft', TEXT],
  ['medal-bronze-on-soft', 'medal-bronze-soft', TEXT],
  ['medal-gold', 'card', UI],
  ['medal-silver', 'card', UI],
  ['medal-bronze', 'card', UI],
  // UI marks
  ['input', 'background', UI],
  ['ring', 'background', UI],
  ['sidebar-ring', 'sidebar', UI],
  ['chart-1', 'card', UI],
  ['chart-2', 'card', UI],
  ['chart-3', 'card', UI],
  ['chart-4', 'card', UI],
  ['chart-5', 'card', UI],
];

const THEMES = [
  { name: 'light', selectors: [':root'], pairs: SEMANTIC_PAIRS },
  // Ticket #42 fills this in with the dark pairs.
  { name: 'dark', selectors: ['.dark'], pairs: [] },
];

/** selector -> { token: raw value }, merging repeated blocks. */
function parseBlocks(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = new Map();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(stripped))) {
    const selector = m[1].split(/[;}]/).pop().trim();
    const decls = blocks.get(selector) ?? {};
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const name = d.slice(0, i).trim();
      if (name.startsWith('--')) decls[name.slice(2)] = d.slice(i + 1).trim();
    }
    blocks.set(selector, decls);
  }
  return blocks;
}

function resolveToken(tokens, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`circular token --${name}`);
  seen.add(name);
  const raw = tokens[name];
  if (raw === undefined) throw new Error(`token --${name} is not defined`);
  const alias = /^var\(--([\w-]+)\)$/.exec(raw);
  return alias ? resolveToken(tokens, alias[1], seen) : raw;
}

function parseHex(value, name) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!m) throw new Error(`--${name} is not a hex colour: "${value}"`);
  let h = m[1];
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function luminance([r, g, b]) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(fgHex, bgHex) {
  const a = luminance(parseHex(fgHex, 'fg'));
  const b = luminance(parseHex(bgHex, 'bg'));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function main() {
  const blocks = parseBlocks(readFileSync(CSS_PATH, 'utf8'));
  const base = {};
  let failures = 0;
  const lightSelectors = THEMES[0].selectors;
  for (const s of lightSelectors) Object.assign(base, blocks.get(s) ?? {});

  for (const theme of THEMES) {
    if (theme.pairs.length === 0) {
      console.log(`${theme.name}: no pairs defined, skipped`);
      continue;
    }
    const tokens = { ...base };
    for (const s of theme.selectors) Object.assign(tokens, blocks.get(s) ?? {});
    console.log(`${theme.name}:`);
    for (const [fg, bg, min] of theme.pairs) {
      let line;
      try {
        const fgV = resolveToken(tokens, fg);
        const bgV = resolveToken(tokens, bg);
        const ratio = contrast(fgV, bgV);
        const ok = ratio >= min;
        if (!ok) failures++;
        line = `  ${ok ? 'PASS' : 'FAIL'} ${ratio.toFixed(2)}:1 (>= ${min}) --${fg} ${fgV} on --${bg} ${bgV}`;
      } catch (e) {
        failures++;
        line = `  FAIL ${e.message} (pair --${fg} / --${bg})`;
      }
      console.log(line);
    }
  }
  if (failures) {
    console.error(`\n${failures} contrast check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll contrast checks passed');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
