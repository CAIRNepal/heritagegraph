#!/usr/bin/env node
/**
 * Design-language audit for the curator app (ticket #47).
 *
 * Greps src/ (excluding src/components/ui, tests and globals.css, where the
 * tokens are defined) for leftovers of the old visual language and prints
 * counts per rule and per file. Violations covered by an entry in
 * scripts/audit-design.allowlist.json are reported separately and do not fail.
 *
 * Exits 1 while any un-allowlisted violation remains.
 *
 * Allowlist entry: { file, rule, match?, reason }. `file` is a path relative
 * to heritage_graph_ui/ (a trailing "/" matches a directory prefix); `match`
 * (optional) is a substring the offending line must contain.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative, join, sep } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const SRC = join(ROOT, 'src');
const ALLOWLIST = join(here, 'audit-design.allowlist.json');

const PALETTE =
  'gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PROP =
  'bg|text|border|ring|from|to|via|fill|stroke|divide|outline|decoration|accent|caret|placeholder';

const RULES = [
  { id: 'shadow', re: /(?<![\w-])(?:[\w-]+:)*(?:shadow-(?:md|lg|xl|2xl|inner|\[)|drop-shadow(?:-\w+)?)/g },
  { id: 'backdrop-blur', re: /backdrop-blur(?:-[\w[\]./]+)?/g },
  { id: 'glass-overlay', re: /(?<![\w-])(?:[\w-]+:)*bg-(?:white|black|background|card|popover)\/\d+/g },
  { id: 'hover-lift', re: /(?:group-)?hover:(?:-?scale-|-?translate-)[\w[\]./-]*/g },
  { id: 'rounded-large', re: /(?<![\w-])(?:[\w-]+:)*rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br))?-(?:sm|md|lg|xl|2xl|3xl|\[[^\]]+\])(?![\w-])/g },
  { id: 'rounded-full', re: /(?<![\w-])(?:[\w-]+:)*rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br))?-full(?![\w-])/g },
  { id: 'hex-colour', re: /(?<=["'`\s(\[:=,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g },
  { id: 'func-colour', re: /\b(?:rgba?|hsla?|oklch|oklab)\(\s*[\d.]/g },
  { id: 'palette-colour', re: new RegExp(String.raw`(?<![\w-])(?:[\w-]+:)*(?:${PROP})-(?:${PALETTE})-\d{2,3}(?:/\d+)?(?![\w-])`, 'g') },
  { id: 'white-black', re: new RegExp(String.raw`(?<![\w-])(?:[\w-]+:)*(?:${PROP})-(?:white|black)(?![\w/-])`, 'g') },
  // Non-hero gradients. `from-hero-from to-hero-to` is the one sanctioned gradient (white-on-dark banners).
  { id: 'gradient', re: /(?<![\w-])(?:[\w-]+:)*(?:from|via|to)-(?:primary|accent|secondary|success|warning|destructive)(?:\/[\w.[\]]+)?(?![\w-])/g },
  { id: 'gradient', unless: /hero-(?:from|to)/, re: /(?<![\w-])(?:[\w-]+:)*bg-(?:gradient-to-\w+|linear-to-\w+)(?![\w-])/g },
  // Regression guards for the mistakes the codemod left behind (PR #49 review).
  // Solid status colours at 25%+ alpha are neither a tint nor a solid: text-X (or the
  // default foreground) on them is unreadable. Use bg-warning-soft + text-warning-on-soft,
  // a /5../20 tint with text-X, or a solid fill with its -foreground. State-prefixed
  // variants (hover:bg-success/90 on a solid button) are exempt.
  { id: 'status-alpha-fill', count: (line) => {
      let n = 0;
      for (const m of line.matchAll(/(?<![\w-])((?:[\w-]+:)*)bg-(?:warning|success|destructive)\/(\d+)(?![\w-])/g)) {
        if (Number(m[2]) >= 25 && !/(?:hover|focus|focus-visible|active|group-hover):/.test(m[1])) n++;
      }
      return n;
    } },
  // from-/to-/via- stop classes only paint with a bg-gradient-to-* / bg-linear-* on the same line.
  { id: 'orphan-gradient-stop', count: (line) =>
      /(?<![\w-])(?:[\w-]+:)*(?:from|via|to)-(?!\[)[a-z][\w/.-]*/.test(line) && !/bg-(?:gradient|linear)-to-/.test(line) &&
      /["'`]/.test(line) && /className|=\s*['"`]|:\s*['"`]/.test(line)
        ? 1
        : 0 },
  // Dangling variants left by the motion/hover codemod: a token ending in ':' (motion-reduce:, dark:, hover:).
  { id: 'empty-variant', re: /(?<![\w\]-])(?:[\w-]+:)*(?:motion-reduce|motion-safe|dark|hover|focus|focus-visible|group-hover|active|disabled|sm|md|lg|xl|2xl):(?=["'`}]|\s+[\w[\]-]+:)/g },
  // bg-X ... hover:bg-X (identical): a hover that changes nothing.
  { id: 'noop-hover', count: (line) => {
      let n = 0;
      const seen = new Set();
      for (const m of line.matchAll(/(?<![\w:-])bg-([\w-]+(?:\/\d+)?)(?![\w-])/g)) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        const esc = m[1].replace(/[/.]/g, '\$&');
        if (new RegExp(`(?<![\w-])hover:bg-${esc}(?![\w/-])`).test(line)) n++;
      }
      return n;
    } },
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(ROOT, p).split(sep).join('/');
    if (rel === 'src/components/ui' || rel === 'src/app/globals.css') continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?|mjs|css)$/.test(name) && !/\.(test|spec)\./.test(name)) out.push(p);
  }
  return out;
}

const allow = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
const isAllowed = (file, rule, line) =>
  allow.some(
    (a) =>
      a.rule === rule &&
      [].concat(a.files ?? a.file).some((f) => (f.endsWith('/') ? file.startsWith(f) : f === file)) &&
      (!a.match || line.includes(a.match)),
  );

const violations = [];
const allowed = [];
for (const abs of walk(SRC)) {
  const file = relative(ROOT, abs).split(sep).join('/');
  const lines = readFileSync(abs, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
    for (const rule of RULES) {
      if (rule.unless && rule.unless.test(line)) continue;
      const n = rule.count ? rule.count(line) : (line.match(rule.re) || []).length;
      for (let k = 0; k < n; k++) {
        const rec = { file, rule: rule.id, line: i + 1, text: t.slice(0, 140) };
        (isAllowed(file, rule.id, line) ? allowed : violations).push(rec);
      }
    }
  });
}

function summarise(list, title) {
  console.log(`\n== ${title}: ${list.length} ==`);
  const byRule = {};
  const byFile = {};
  for (const v of list) {
    byRule[v.rule] = (byRule[v.rule] || 0) + 1;
    byFile[v.file] = (byFile[v.file] || 0) + 1;
  }
  for (const [r, c] of Object.entries(byRule).sort()) console.log(`  rule ${r.padEnd(16)} ${c}`);
  if (list === violations || process.argv.includes('--verbose')) {
    for (const [f, c] of Object.entries(byFile).sort((a, b) => b[1] - a[1])) console.log(`  ${String(c).padStart(4)}  ${f}`);
  }
}

summarise(violations, 'un-allowlisted violations');
summarise(allowed, 'allowlisted');
if (process.argv.includes('--lines')) for (const v of violations) console.log(`${v.file}:${v.line} [${v.rule}] ${v.text}`);
if (violations.length) {
  console.log('\ncheck:design FAILED (run with --lines to list each violation)');
  process.exit(1);
}
console.log('\ncheck:design OK');
