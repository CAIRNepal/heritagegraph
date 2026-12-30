/**
 * The message areas. Each area is one file per interface language under
 * src/i18n/messages/<locale>/<area>.json, owned by the components that use it.
 * `scripts/check-locale-parity.mjs` requires every area to carry the same keys
 * in every locale.
 */
export const AREAS = [
  "common",
  "chrome",
  "home",
  "explore",
  "record",
  "recordSections",
  "howItWorks",
  "chat",
  "apiDocs",
  "misc",
  "tree",
] as const;

export type Area = (typeof AREAS)[number];
