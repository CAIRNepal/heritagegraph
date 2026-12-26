/**
 * Backport of a Next.js 16 fix to next/font/google on Next 15.
 *
 * Google Fonts sometimes returns font files as /l/font?kit=... URLs with no
 * extension. Next 15 then fails the build with "Cannot read properties of null
 * (reading '1')". Those files are WOFF2. Delete this script and its prebuild
 * entry once the app is on Next 16.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const loader = createRequire(import.meta.url).resolve(
  'next/dist/compiled/@next/font/dist/google/loader.js',
);
const broken = String.raw`/\.(woff|woff2|eot|ttf|otf)$/.exec(googleFontFileUrl)[1]`;
const fixed = String.raw`(/\.(woff|woff2|eot|ttf|otf)$/.exec(googleFontFileUrl)?.[1] ?? 'woff2')`;
const source = readFileSync(loader, 'utf8');

if (source.includes(broken)) {
  writeFileSync(loader, source.replace(broken, fixed));
  console.log('Patched next/font for Google font URLs without an extension.');
} else if (!source.includes(fixed)) {
  console.warn('patch-next-font: the Next.js loader has changed; this script may no longer be needed.');
}
