---
name: Editorial Cultural Archive
colors:
  surface: '#fbf8fc'
  surface-dim: '#dcd9dd'
  surface-bright: '#fbf8fc'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f6f2f7'
  surface-container: '#f0edf1'
  surface-container-high: '#eae7eb'
  surface-container-highest: '#e4e1e6'
  on-surface: '#1b1b1e'
  on-surface-variant: '#57423f'
  inverse-surface: '#303033'
  inverse-on-surface: '#f3f0f4'
  outline: '#8a716e'
  outline-variant: '#dec0bb'
  surface-tint: '#a43b2f'
  primary: '#791c14'
  on-primary: '#ffffff'
  primary-container: '#993328'
  on-primary-container: '#ffbbb1'
  inverse-primary: '#ffb4a9'
  secondary: '#5e5e67'
  on-secondary: '#ffffff'
  secondary-container: '#e0dee9'
  on-secondary-container: '#62626b'
  tertiary: '#4a3c30'
  on-tertiary: '#ffffff'
  tertiary-container: '#635345'
  on-tertiary-container: '#ddc8b6'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#ffdad5'
  primary-fixed-dim: '#ffb4a9'
  on-primary-fixed: '#410001'
  on-primary-fixed-variant: '#84241b'
  secondary-fixed: '#e3e1ec'
  secondary-fixed-dim: '#c7c5d0'
  on-secondary-fixed: '#1a1b23'
  on-secondary-fixed-variant: '#46464f'
  tertiary-fixed: '#f5decd'
  tertiary-fixed-dim: '#d8c3b2'
  on-tertiary-fixed: '#25190f'
  on-tertiary-fixed-variant: '#534437'
  background: '#fbf8fc'
  on-background: '#1b1b1e'
  surface-variant: '#e4e1e6'
typography:
  display-hero:
    fontFamily: Newsreader
    fontSize: 3.5rem
    fontWeight: '400'
    lineHeight: 4rem
    letterSpacing: -0.02em
  display-hero-mobile:
    fontFamily: Newsreader
    fontSize: 2.25rem
    fontWeight: '400'
    lineHeight: 2.75rem
    letterSpacing: -0.015em
  headline-lg:
    fontFamily: Newsreader
    fontSize: 2.25rem
    fontWeight: '400'
    lineHeight: 2.75rem
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Newsreader
    fontSize: 1.75rem
    fontWeight: '400'
    lineHeight: 2.25rem
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Newsreader
    fontSize: 1.5rem
    fontWeight: '400'
    lineHeight: 2rem
    letterSpacing: -0.005em
  headline-sm:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: '500'
    lineHeight: 1.5rem
    letterSpacing: '0'
  body-lg:
    fontFamily: Newsreader
    fontSize: 1.25rem
    fontWeight: '400'
    lineHeight: 1.875rem
    letterSpacing: 0.005em
  body-md:
    fontFamily: Inter
    fontSize: 0.9375rem
    fontWeight: '400'
    lineHeight: 1.5rem
    letterSpacing: -0.005em
  body-sm:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.25rem
    letterSpacing: '0'
  script-devanagari:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: '400'
    lineHeight: 1.6rem
    letterSpacing: '0'
  label-caps:
    fontFamily: Inter
    fontSize: 0.6875rem
    fontWeight: '600'
    lineHeight: 1rem
    letterSpacing: 0.08em
  meta-mono:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1rem
    letterSpacing: 0.02em
spacing:
  gutter: 1.5rem
  gutter-tablet: 1.25rem
  gutter-mobile: 1rem
  margin: 3rem
  margin-tablet: 2rem
  margin-mobile: 1.25rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
  space-2xl: 4rem
---

## Brand & Style

This design system embodies the quiet rigor of a national museum catalogue intertwined with the precision of an academic semantic encyclopedia. Designed for researchers, cultural documentarians, curators, and discerning global travelers, it treats intangible and physical heritage not as entertainment or gamified tourist bites, but as enduring human memory.

The aesthetic philosophy centers on **Refined Editorial Minimalism**:
- **Timeless Authority:** Surfaces avoid synthetic trends like glassmorphism, aggressive elevations, high-gloss gradients, or loud interactive cues. The platform reads with the stillness and dignity of a bespoke cloth-bound monograph.
- **Dual-Script Typographic Respect:** Devanagari script and Latin transliterations are treated as equal aesthetic partners. Script transitions are balanced in baseline alignment, stroke contrast, and visual rhythm.
- **Quiet Discoverability:** Navigation relies on semantic linkage, archival taxonomy, and structured knowledge graphs rather than commercial vanity metrics, promotional banners, or ratings.

## Colors

The palette draws directly from the architectural materials of the Kathmandu Valley: weathered brick, baked terracotta, unlacquered bronze, and handmade *lokta* paper.

- **Primary Accent (`#993328` - Antique Madder / Cinnabar):** Used with extreme restraint. Reserved strictly for primary callouts, semantic link accents, active graph nodes, and crucial cultural categories. It must never coat expansive surfaces.
- **Secondary Neutral (`#52525B` - Slate Zinc):** The foundation for scholarly metadata, secondary headers, field labels, provenance tags, and Devanagari transliteration sub-lines.
- **Tertiary Accent (`#8C7A6B` - Patina Ochre/Stone):** Applied to subtle structural dividing elements, epoch indicators, architectural coordinates, and subtle hover borders.
- **Neutral Foreground (`#18181B` - Deep Carbon):** Deep near-black providing definitive legibility for primary scholarship, record titles, and historical narratives.
- **Surfaces:**
  - Canvas Base: `#FAF9F5` (Warm Lokta Parchment)
  - Surface Subdued: `#F4F2EC` (Aged Lime Plaster)
  - Surface Border / Hairline: `#E5E4DE` (Muted Warm Stone)
  - Interactive Hover Surface: `#EDEAE1`

## Typography

The type system creates an intentional tension between **Newsreader** (used for monument titles, historical citations, and long-form narrative prose) and **Inter** (providing surgical, neutral clarity for semantic attributes, coordinates, timelines, and classifications).

- **Dual-Script Pairings:** When rendering heritage titles, present the primary Romanization in `headline-lg` or `headline-md` followed immediately by the native script (नेपाली / नेपाल भाषा) in `script-devanagari` using `#52525B`. Baseline alignment must be optically calibrated so diacritics do not disrupt surrounding vertical margins.
- **Prose Reading Columns:** Long-form architectural and historical documentation must be set strictly in `body-lg` (Newsreader) or `body-md` (Inter) with a maximum width of 65 characters (`65ch`) to ensure effortless scholarly reading.
- **Editorial Metadata:** Field labels, catalogue numbers, and inventory IDs utilize `label-caps` in uppercase with deliberate tracking (`0.08em`) to mimic index entries from physical museum registries.

## Layout & Spacing

The system operates on an asymmetric 12-column editorial grid on desktop, scaling to 6 columns on tablet, and a disciplined single- or double-column structure on mobile.

- **Generous Canvas Margins:** The canvas avoids edge bleed for content blocks. Ample gutters (`margin`: `3rem` on desktop) insulate the archive content, establishing a serene, contemplative framing.
- **Semantic Split Canvas:** Main heritage entity views use an asymmetrical 7:5 ratio. The left 7 columns hold editorial text, iconography archives, and historical narratives; the right 5 columns hold the semantic relation graph, architectural timelines, metadata tables, and GIS coordinates.
- **Vertical Rhythm:** Space is structural rather than decorative. Large thematic jumps use `space-2xl` (`4rem`), while close contextual bindings (such as a photo plate and its archival attribution) use `space-xs` (`0.25rem`).

## Elevation & Depth

This system intentionally rejects multi-tiered box shadows, diffuse colored glows, and blurred surfaces. Depth is purely architectural and tactile, articulated through:

1. **Flat Tonal Inset:** Structural layering relies on slight shifts in background value (`#FAF9F5` base canvas vs. `#F4F2EC` archival reference containers).
2. **Hairline Rules (1px):** Enclosures, metadata tables, and cards are bounded by solid 1px borders in Stone Slate (`#E5E4DE`). Never use borders heavier than 1px.
3. **Hover Surface Feedback:** Interactive entities and index entries do not lift along the Z-axis. On cursor hover, the background subtly transitions from transparent to `#EDEAE1`, accompanied by a shift in border tone to `#8C7A6B`.
4. **Permanent Crispness:** Images, diagrams, and historical rubbings are framed flush with 1px hairline enclosures, avoiding floating elevation to maintain the physical impression of documents laid flat upon a curator’s table.

## Shapes

The design system employs a strict **Sharp (`roundedness: 0`)** geometry across all primary entities:
- Cards, image frames, search inputs, data tables, and major semantic grouping containers use sharp `0px` corners. This reflects the hard-edged precision of traditional stone lintels, brick masonry joints, and classical printed folio pages.
- The sole exception is reserved for categorical graph relation pills and inline classification tags, which may employ a microscopic `1px` to `2px` chamfer solely to prevent corner aliasing in dense textual nodes.

## Components

### Buttons & Navigation Links
- **Primary Archival Action:** Solid `#18181B` background, `#FAF9F5` text, sharp `0px` border radius, uppercase `label-caps` typography, `space-sm` vertical by `space-lg` horizontal padding. Hover shifts to `#993328`.
- **Secondary Action:** Transparent background, 1px `#E5E4DE` border, `#18181B` text. Hover shifts border to `#18181B`.
- **Text Link / Citation:** Understated `#18181B` body text with a continuous 1px `#993328` underline offset by `3px`. On hover, the text color shifts to `#993328`.

### Entity Cards (Heritage Artefacts, Monuments & Sites)
- Structured with a clean 1px `#E5E4DE` boundary, no shadow, flush layout.
- High-fidelity archival image displayed at an exact 4:3 or 16:9 ratio, anchored directly to top edges with zero internal card padding.
- Card body uses `space-md` interior padding: contains category/epoch label (`label-caps`, `#8C7A6B`), monument English title (`headline-md`), native script subhead (`script-devanagari`), and a tabular row for century/location metadata.

### Graph Relationship Chips & Semantic Nodes
- Flat, non-pill rectangles with 1px border `#E5E4DE`, background `#F4F2EC`.
- Prefix label in `#52525B` indicating semantic relation (e.g., `PATRON:`, `ARCHITECTURAL STYLE:`, `ASSOCIATED GUTHI:`), followed by the entity value in bold `#18181B`.
- Hover state changes the border to `#993328` and background to `#FAF9F5`.

### Typographic Knowledge Tables
- Strict 1px bottom border for table headers using `#E5E4DE`.
- Header cells styled in `label-caps`, `#52525B`, left-aligned.
- Alternating row fills are prohibited; rows rely purely on horizontal 1px hairline rules with `space-sm` padding for airy legibility.
- Data values are set in `body-sm` (`#18181B`), with numeric data (e.g., elevation, coordinates, year of consecration) set in tabular lining figures.

### Form Inputs & Catalogue Search
- Border-only architecture: 1px `#E5E4DE` bounding box, `#FAF9F5` field background, no inner shadow.
- Focus state: replaces the border with 1px `#18181B`. No glow, no ring halo.
- Placeholder text set in `#71717A` with an editorial tone (e.g., *"Search by monument name, deity, Licchavi inscription, or toponym..."*).

### Media Plates & Visual Citations
- Unadorned frames with an attached footer metadata strip containing archival accession number, original photographer/sketch artist, date recorded, and current conservation status.
- Captions strictly in `body-sm` (`#52525B`) positioned beneath the plate, never overlaid as translucent gradients.
## Public landing site deviations (`heritage_graph_landing`)

The landing site reads from this system but departs from it on purpose. Its tokens live in `heritage_graph_landing/src/app/globals.css`, which is the source of truth for that app.

- **Palette:** neutral on-surface black and greys replace the maroon primary/accent and the warm greys. `primary`, `accent` and `foreground` are therefore the same colour, so hover states use underline or a background shift, never a colour change.
- **Hero band:** `--hero` / `--hero-foreground` give the featured banner and record header a dark band in both themes (it does not invert to a light slab in dark mode).
- **Form fields:** borders use the `outline` token (at least 3:1 against the page) instead of the 1px hairline, and keyboard focus adds a 2px outline in addition to the border change, so focus is visible without relying on a 1px colour shift.
- **Targets and labels:** interactive controls are at least 44px; `label-caps` is 12px.
- **Theme:** `color-scheme` follows the active theme, and `theme-color` is set per scheme.
