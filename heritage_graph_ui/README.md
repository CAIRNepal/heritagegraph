This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Design language

The app uses the "Editorial Cultural Archive" language from DESIGN.md (an external spec; it is not checked into this repo, and code comments cite it): parchment surfaces, carbon text, cinnabar primary, flat 1px hairlines, sharp corners.

- **Tokens** are CSS variables in `src/app/globals.css`: `:root` for light, `.dark` for dark, exposed to Tailwind through `@theme inline`. Colours are defined only there; never add literal colours in components. `--radius` is `0`, and every `--shadow-*` token is zero.
- **Fonts** are loaded with [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) in `src/app/layout.tsx`: Inter (`--font-sans`) and Newsreader (`--font-serif`). Noto Sans Devanagari and Noto Serif Devanagari are loaded for Nepali and rebound to `--font-sans` / `--font-serif` under `body:lang(ne)`, which also raises line-height to 1.7. This deliberately deviates from DESIGN.md, which names Inter for Devanagari: Inter and Newsreader have no Devanagari glyphs, so Nepali would otherwise fall back to an arbitrary system font.
- **Editorial utilities** in `globals.css`: `label-caps` (11px uppercase, 0.08em tracking), `reading-column` (65ch, centred), `tabular-figures`, `field-scope` (on an ancestor: inputs, textareas and select triggers become border-only with a `--input` border and a 1px foreground focus border; invalid keeps the destructive border), and `hairline-table` (on a `<table>`: label-caps headers, 1px row rules, no banding).
- **Button and link styles**: `archivalPrimaryButton`, `archivalSecondaryButton` and `archivalTextLink` in `src/lib/shell-styles.ts`, composed with `cn()` on top of the shadcn `Button`.
- **Portals**: dialog, sheet, drawer and popover content renders outside the page tree, so a page-level `field-scope` does not reach it; add `className="field-scope"` on the `DialogContent` / `PopoverContent` that holds inputs.
- **Flat rules**: no shadows, backdrop blur, hover lift or large radii. `rounded-full` is for avatars, status dots, pills and round icon buttons only.
- **`src/components/ui/` primitives must not be edited.** Restyle with tokens, the utilities above, or wrapper classes.
- Meaning-bearing colours (graph node and ontology palette, atlas era colours, map markers) are data colours and stay as they are.

### Checks

```bash
npm run check:contrast   # WCAG AA on token pairs in globals.css, light and dark
npm run check:design     # grep src/ for old-language leftovers
```

`check:contrast` (`scripts/check-contrast.mjs`) parses `globals.css` and checks listed foreground/background pairs for both `:root` and `.dark`: 4.5:1 for text, 3:1 for UI marks (input border, focus ring, chart and medal marks), plus a 1.25 floor for the sidebar-accent and accent state fills (a deliberately quiet hover/active surface, not a WCAG number). It also checks that the atlas era colours are distinguishable from each other. `--border` and `--sidebar-border` are not checked (decorative hairlines). It exits 1 on any failure; run it after changing any token.

`check:design` (`scripts/audit-design.mjs`) scans `src/` (excluding `src/components/ui`, tests and `globals.css`) for shadows, backdrop blur, glass overlays, hover lift, large radii, `rounded-full`, hex/`rgb()`/`hsl()`/`oklch()` colours, palette colour classes, `white`/`black` utilities and non-hero gradients. Entries in `scripts/audit-design.allowlist.json` (`file` or `files`, `rule`, optional `match` substring, and a `reason`) mark intentional exceptions, such as data colours, canvas renderers that need literal colours, and genuine avatars and dots. Allowlisted hits are counted separately and do not fail; any other hit exits 1. Use `--lines` to list violations. Add an allowlist entry only with a reason that explains why a token will not do.

Human visual review is tracked in `DESIGN_REVIEW_CHECKLIST.md`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Project Documentation

This frontend is part of the HeritageGraph project. Full project documentation (developer guides, contributor docs, API reference, and translations) are available in the repository `docs/` folder and published to GitHub Pages:

- Local source: `docs/en/` and `docs/ne/`
- Published site (placeholder): https://cairnepal.github.io/heritagegraph/

Please contribute docs edits under `docs/en/` and add Nepali translations under `docs/ne/`.
