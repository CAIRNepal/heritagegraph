#!/usr/bin/env node
/**
 * WCAG contrast check for the design tokens in src/app/globals.css.
 *
 * Dependency-free. Parses the CSS custom properties out of the stylesheet,
 * resolves `var(--x)` aliases, and checks each listed foreground/background
 * pair against WCAG 2.x AA: 4.5:1 for text, 3:1 for large text and UI marks
 * (focus rings, input borders, chart/medal marks).
 *
 * Exits 1 if any pair fails or a token is missing/unparsable.
 *
 * Adding a theme (e.g. dark mode): add an entry to THEMES with the selectors
 * that define it (later selectors override earlier ones, on top of the light
 * theme) and its pairs. A theme with an empty pair list is skipped.
 *
 * Deliberately not checked: --border / --sidebar-border (decorative hairlines,
 * not required to reach 3:1; interactive input edges use --input, which is).
 * Data colours (graph node palette) are out of scope. The atlas era colours
 * are data too, but get their own distinguishability check (see ERA_*).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const CSS_PATH = resolve(here, '../src/app/globals.css');

const TEXT = 4.5;
const UI = 3;
const STATE_FILL = 1.25;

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
  ['primary-fill-foreground', 'primary-fill', TEXT],
  ['primary-foreground', 'primary-fill', TEXT],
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
  // State fills: the active / hover surface of a nav row or menu item has to
  // be distinguishable from the surface it sits on (the row's text colour does
  // not change, so the fill is the only cue). 1.25 is a floor for a quiet
  // fill, not a WCAG number; DESIGN.md wants hover to stay subtle.
  ['sidebar-accent', 'sidebar', STATE_FILL],
  ['accent', 'popover', STATE_FILL],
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
  { name: 'dark', selectors: ['.dark'], pairs: SEMANTIC_PAIRS },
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

/* ---- Atlas era colours (--atlas-era-*) ----
 * Each era colour must (a) hold >= 3:1 against the surfaces it is drawn on
 * (marks on the map and legend swatches: WCAG non-text 3:1), and (b) be
 * distinguishable from every other era colour and from the theme's primary
 * accent. Distinguishable = CIEDE2000 >= ERA_MIN_DE. 10 is well above the
 * "just noticeable" range (~2.3) and the "perceptible at a glance" range (~5),
 * so small filled dots on a busy basemap still separate. */
const ERA_MIN_DE = 10;
const ERA_SURFACES = ['card', 'background', 'muted'];
const ERA_ORDER = ['early', 'licchavi', 'transitional', 'malla', 'shah', 'undated'];

function toLab([r, g, b]) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [f(X), f(Y), f(Z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIEDE2000 (Sharma, Wu, Dalal 2005), kL = kC = kH = 1. */
export function deltaE2000(hexA, hexB) {
  const [L1, a1, b1] = toLab(parseHex(hexA, 'a'));
  const [L2, a2, b2] = toLab(parseHex(hexB, 'b'));
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (b, a) => (b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360);
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lpm = (L1 + L2) / 2;
  const Cpm = (C1p + C2p) / 2;
  let hpm = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hpm /= 2;
    else hpm = (h1p + h2p < 360 ? hpm + 360 : hpm - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(hpm - 30)) +
    0.24 * Math.cos(rad(2 * hpm)) +
    0.32 * Math.cos(rad(3 * hpm + 6)) -
    0.2 * Math.cos(rad(4 * hpm - 63));
  const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2);
  const Sc = 1 + 0.045 * Cpm;
  const Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}

/** Returns failure count; logs each check. */
function checkEras(themeName, tokens) {
  let failures = 0;
  console.log(`${themeName} atlas eras:`);
  const eras = [];
  for (const e of ERA_ORDER) {
    try {
      eras.push([`atlas-era-${e}`, resolveToken(tokens, `atlas-era-${e}`)]);
    } catch (err) {
      failures++;
      console.log(`  FAIL ${err.message}`);
    }
  }
  const report = (ok, text) => {
    if (!ok) failures++;
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${text}`);
  };
  for (const [name, hex] of eras) {
    for (const s of ERA_SURFACES) {
      const sv = resolveToken(tokens, s);
      const r = contrast(hex, sv);
      report(r >= UI, `${r.toFixed(2)}:1 (>= ${UI}) --${name} ${hex} on --${s} ${sv}`);
    }
  }
  const primary = resolveToken(tokens, 'primary');
  const all = [...eras, ['primary', primary]];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (!all[i][0].startsWith('atlas-era') && !all[j][0].startsWith('atlas-era')) continue;
      const d = deltaE2000(all[i][1], all[j][1]);
      report(d >= ERA_MIN_DE, `dE00 ${d.toFixed(1)} (>= ${ERA_MIN_DE}) --${all[i][0]} ${all[i][1]} vs --${all[j][0]} ${all[j][1]}`);
    }
  }
  return failures;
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
    failures += checkEras(theme.name, tokens);
  }
  if (failures) {
    console.error(`\n${failures} contrast check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll contrast checks passed');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
