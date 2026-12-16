# Branding

HeritageGraph's identity is a ring of six nodes around a teal hub. Three crimson nodes stand for tangible heritage (monument, manuscript, vessel) and three gold nodes for intangible heritage (ritual lamp, music, oral tradition).

Every file on this page is served from the repository at `heritage_graph_ui/public/brand/`. The rules behind them are in `DESIGN.md` at the repository root. Click a file name to download it.

## Logo

The horizontal logo pairs the symbol with the wordmark and the tagline. Use it where it can be shown at 120 px tall or more, so the tagline stays readable. In app headers, drawers and footers, the apps instead pair the detailed symbol with the wordmark set as live text.

| Light backgrounds | Dark backgrounds |
|---|---|
| <div class="hg-brand-tile"><img src="assets/hg-logo-horizontal.svg" alt="HeritageGraph horizontal logo" width="360"></div> | <div class="hg-brand-tile hg-brand-tile--dark"><img src="assets/hg-logo-horizontal-dark.svg" alt="HeritageGraph horizontal logo, dark background version" width="360"></div> |
| [hg-logo-horizontal.svg](assets/hg-logo-horizontal.svg) | [hg-logo-horizontal-dark.svg](assets/hg-logo-horizontal-dark.svg) |
| Ivory or white pages, print, slides. | Graph Teal or Night Teal bands, dark-mode screens. |

## Symbol

The symbol comes in three drawings. Pick by display size, not by taste.

| Drawing | File | Use at |
|---|---|---|
| <div class="hg-brand-tile"><img src="assets/hg-symbol.svg" alt="Detailed symbol" width="96"></div> | [hg-symbol.svg](assets/hg-symbol.svg) | 64 px and above. Fine strokes, outlined gold nodes, pictograms inside the nodes. |
| <div class="hg-brand-tile"><img src="assets/hg-symbol-simple.svg" alt="Simplified symbol" width="96"></div> | [hg-symbol-simple.svg](assets/hg-symbol-simple.svg) | 32 to 63 px. Heavier 2.6 strokes, solid gold nodes, no pictograms. |
| <div class="hg-brand-tile hg-brand-tile--dark"><img src="assets/hg-symbol-dark.svg" alt="Symbol for dark backgrounds" width="96"></div> | [hg-symbol-dark.svg](assets/hg-symbol-dark.svg) | Detailed drawing for dark backgrounds, 64 px and above. |

Below 32 px, such as a browser tab, use the favicon instead.

## Wordmark

"Heritage" in Heritage Crimson and "Graph" in Graph Teal, set in Cormorant Garamond SemiBold with tight tracking.

<div class="hg-brand-tile"><img src="assets/hg-wordmark.svg" alt="HeritageGraph wordmark" width="320"></div>

[hg-wordmark.svg](assets/hg-wordmark.svg). On dark backgrounds set the wordmark as live text, with "Heritage" in Crimson on Dark (`#c4463b`) and "Graph" in ivory.

## Favicon and app icons

| Preview | File | Size | Use |
|---|---|---|---|
| <div class="hg-brand-tile hg-brand-tile--flush"><img src="assets/favicon.svg" alt="Favicon" width="64"></div> | [favicon.svg](assets/favicon.svg) | Vector | Browser tab icon for modern browsers. |
| <div class="hg-brand-tile hg-brand-tile--flush"><img src="assets/favicon.ico" alt="Favicon ICO" width="32"></div> | [favicon.ico](assets/favicon.ico) | Multi-size | Fallback tab icon. |
| <div class="hg-brand-tile hg-brand-tile--flush"><img src="assets/apple-touch-icon.png" alt="Apple touch icon" width="64"></div> | [apple-touch-icon.png](assets/apple-touch-icon.png) | 180 × 180 | iOS home screen. |
| <div class="hg-brand-tile hg-brand-tile--flush"><img src="assets/icon-192.png" alt="App icon 192" width="64"></div> | [icon-192.png](assets/icon-192.png) | 192 × 192 | Web app manifest. |
| <div class="hg-brand-tile hg-brand-tile--flush"><img src="assets/icon-512.png" alt="App icon 512" width="64"></div> | [icon-512.png](assets/icon-512.png) | 512 × 512 | Web app manifest, splash screens. |

## Colour

Three roles, kept apart: **crimson acts, teal frames, gold marks.**

| Swatch | Name | Hex | Role |
|---|---|---|---|
| <span class="hg-swatch" style="background:#9e2b25"></span> | Heritage Crimson | `#9e2b25` | Buttons, links, focus rings, the tangible nodes. |
| <span class="hg-swatch" style="background:#0e3b43"></span> | Graph Teal | `#0e3b43` | Text, bands that frame content, the hub and connecting lines. |
| <span class="hg-swatch" style="background:#c79a3b"></span> | Temple Gold | `#c79a3b` | The intangible nodes, small accents, progress rules. Never body text. |
| <span class="hg-swatch" style="background:#f7f3ea"></span> | Ivory | `#f7f3ea` | Page background in light mode. |
| <span class="hg-swatch" style="background:#0c2b31"></span> | Night Teal | `#0c2b31` | Page background in dark mode. |
| <span class="hg-swatch" style="background:#c4463b"></span> | Crimson on Dark | `#c4463b` | Crimson fills and the wordmark on dark backgrounds. |
| <span class="hg-swatch" style="background:#8fb3b8"></span> | Teal Lifted | `#8fb3b8` | Lines and icons on dark backgrounds. |

The full token list, including surfaces, outlines and chart colours, is in the front matter of `DESIGN.md`.

## Typography

| Role | Typeface | Weight | Use |
|---|---|---|---|
| Display and headings | Cormorant Garamond | 600 | Page titles, h1 to h3, wordmark. Never lighter than 600. |
| Body and labels | Jost | 400 to 600 | Running text, navigation, buttons. |
| Code | Geist Mono | 400 | Code and identifiers. |

Fallbacks are Noto Serif Devanagari then Georgia for the serif, and Noto Sans Devanagari then system-ui for the sans, so Nepali text renders in matching weight. This documentation site loads the same three faces from `overrides/assets/fonts/`.

## Usage rules

- Do not recolour, stretch, rotate, outline or add effects to the logo or symbol.
- Keep clear space around the logo equal to the height of one node.
- Do not place the light logo on a dark background or the dark logo on a light one.
- Do not use the full logo below 120 px tall; pair the symbol with the wordmark instead.
- Do not use the detailed symbol below 64 px or the simplified symbol below 32 px.
- Do not use crimson for decoration. It means "you can press this".
- Do not use gold for text.
