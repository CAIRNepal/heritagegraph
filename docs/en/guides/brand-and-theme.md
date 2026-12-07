# Brand and theme

How HeritageGraph looks and where each part lives. Both apps (the public site `heritage_graph_landing` and the curator app `heritage_graph_ui`) use the same brand. Keep this page current when the palette, fonts or logo change.

## Source

The brand sheet: palette, typography, symbol rules and the horizontal logo. Everything below is taken from it.

## Colour

| Name | Hex | Job |
|---|---|---|
| Heritage Crimson | `#9E2B25` | Primary actions: buttons, links, focus rings, selected states. "Heritage" in the wordmark. Tangible-heritage nodes. |
| Graph Teal | `#0E3B43` | Ink for marks, hero bands, the graph hub. "Graph" in the wordmark. |
| Night Teal | `#0C2B31` | Body text on light; the dark-mode ground. |
| Temple Gold | `#C79A3B` | Accents and intangible-heritage nodes. Never body text: it is below 3:1 on ivory. |
| Ivory | `#F7F3EA` | Light ground. |
| Crimson on dark | `#C4463B` | The brand crimson on Night Teal (logo, filled sidebar items). |

Dark mode sits on Night Teal. Two crimson tokens handle that:

- `--primary` is for crimson text, links and focus rings. On dark it lifts to `#ee8478`, because `#C4463B` reaches only about 3:1 on Night Teal, below the 4.5:1 text needs.
- `--primary-fill` (with `--primary-fill-foreground`, white) is for filled crimson controls: `#9E2B25` on light, the sheet's `#C4463B` on dark.

The landing site uses `bg-primary-fill` directly. The curator app leaves the shadcn primitives alone; instead a dark-only rule at the end of its `globals.css` points `bg-primary` at `--primary-fill`.

Primary actions (Curator access, Sign in, Ask, form submits) are crimson. The search submit is the one Night Teal button. Text selection is a light crimson tint. Neutrals are tinted (teal-grey text, warm stone borders), never pure grey. Geometry stays square, flat and hairline, as before the migration.

Tokens live only in each app's `src/app/globals.css` (`:root` for light, `.dark` for dark). Components use token utilities (`bg-primary`, `text-muted-foreground`, `text-brand-crimson`), never hex values. In the curator app, run `npm run check:contrast` after changing any value. It checks every text and UI pair against WCAG AA in both themes.

## Type

- **Cormorant Garamond**, SemiBold (600) by default, for headings, display text, large decks (text-xl and up) and the wordmark (`font-serif`). Lighter cuts are too fine on screen, so `.font-serif` defaults to 600. Do not set running prose in it: its small x-height reads weakly at body sizes.
- **Jost** for body, prose, interface text and labels (`font-sans`). `label-caps` is Jost 500 with 0.14em tracking and sets its own font, so it stays Jost even on a heading. The brand tagline uses 0.3em.
- Nepali text still swaps to Noto Sans or Serif Devanagari, because neither face covers Devanagari.

Both faces load through `next/font/google` in each app's `layout.tsx` as `--font-jost` and `--font-cormorant`. In the curator app, `npm run check:fonts` verifies the wiring.

## Logo

| File | Use |
|---|---|
| `components/brand-mark.tsx` (ui), `components/BrandMark.tsx` (landing) | The symbol in the app. Colours come from the `--brand-*` tokens, so it follows the theme. The default has no pictograms (for under 64px, as in the header). Pass `detailed` at 64px and above. |
| `components/wordmark.tsx` / `Wordmark.tsx` | "HeritageGraph" as live text: crimson "Heritage" and teal "Graph" (ivory on dark). |
| `public/brand/hg-logo-horizontal.svg`, `-dark.svg` | Full horizontal lockup (symbol, divider, wordmark, tagline), text outlined. For documents, slides and partner sites. |
| `public/brand/hg-symbol.svg`, `-dark.svg`, `hg-symbol-simple.svg` | Symbol alone, detailed and simplified. |
| `public/brand/hg-wordmark.svg` | Outlined wordmark alone. |
| `favicon.svg`, `favicon.ico` (16/32/48), `apple-touch-icon.png`, `brand/icon-192.png`, `brand/icon-512.png` | Browser and home-screen icons. The favicon is a teal disc with six heavy nodes and the gold star, drawn to read at 16px. |

In the curator app, `favicon.ico` lives in `src/app/` (the Next.js convention). Do not also put one in `public/`, because Next.js refuses a conflicting public file.

Symbol rules from the sheet: keep clear space of one node diameter on every side. The symbol's minimum size is 32px and the horizontal lockup's is 140px. Below 64px, use the symbol without pictograms; below 32px, use the favicon.

What the symbol means: the teal hub with the gold star is the knowledge graph. The crimson nodes are tangible heritage (monument, manuscript, vessel) and the gold nodes are intangible heritage (ritual lamp, music, oral tradition).

## Regenerating the logo files

The SVGs, the two BrandMark components, the PNGs and the ICO are generated, so do not edit them by hand.

```
# once: the two variable fonts (not committed)
mkdir -p tools/brand/fonts
curl -L -o tools/brand/fonts/Cormorant.ttf "https://github.com/google/fonts/raw/main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf"
curl -L -o tools/brand/fonts/Jost.ttf "https://github.com/google/fonts/raw/main/ofl/jost/Jost%5Bwght%5D.ttf"

python tools/brand/genbrand.py .            # SVGs + BrandMark components (needs fontTools)
node tools/brand/genico.mjs . heritage_graph_ui/node_modules/sharp   # PNGs + favicon.ico
```

Change the geometry or colours at the top of `genbrand.py`, rerun both commands, then check the files at their real sizes.

## Not done yet

- The rest of the UI still uses its existing layouts. Only tokens, fonts, logo, wordmark and favicon changed.
- Hardcoded colours flagged by the curator app's `npm run check:design` were already there and were not touched by this change.
- Open Graph / social share images have not been redrawn with the new logo.
