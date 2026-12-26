---
name: HeritageGraph
description: One graph, two heritages. Crimson, teal and gold on ivory, shared by the public landing site and the curator app.
colors:
  heritage-crimson: "#9e2b25"
  crimson-deep: "#7c1f1a"
  crimson-on-dark: "#c4463b"
  crimson-lifted: "#ee8478"
  graph-teal: "#0e3b43"
  night-teal: "#0c2b31"
  hero-deep: "#0a2328"
  teal-lifted: "#8fb3b8"
  temple-gold: "#c79a3b"
  ivory: "#f7f3ea"
  warm-panel: "#fffdf8"
  surface-low: "#f1ebdf"
  surface-container: "#ebe4d5"
  surface-high: "#e2d9c6"
  teal-wash: "#e3ebe9"
  hover-fill: "#ebe3d3"
  teal-grey: "#46585b"
  outline: "#6a7778"
  hairline: "#ded4c1"
  input-stroke: "#8a8272"
  ivory-ink: "#f3eee3"
  night-surface-low: "#10343b"
  night-surface-container: "#143c44"
  night-surface-high: "#1d4a53"
  night-hairline: "#29535b"
  error: "#b3261e"
  warning: "#6b4e0e"
  success: "#2f6b1f"
  chart-ochre: "#9a7424"
  chart-sea: "#4f7f86"
  chart-plum: "#7a4a6e"
typography:
  display:
    fontFamily: "Cormorant Garamond, Noto Serif Devanagari, Georgia, serif"
    fontSize: "3.5rem"
    fontWeight: 600
    lineHeight: "4rem"
    letterSpacing: "-0.02em"
  display-mobile:
    fontFamily: "Cormorant Garamond, Noto Serif Devanagari, Georgia, serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: "2.75rem"
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Cormorant Garamond, Noto Serif Devanagari, Georgia, serif"
    fontWeight: 600
  wordmark:
    fontFamily: "Cormorant Garamond, Georgia, serif"
    fontWeight: 600
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Jost, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: "1.5rem"
  label:
    fontFamily: "Jost, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0.14em"
  label-dense:
    fontFamily: "Jost, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0.14em"
  mono:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontWeight: 400
rounded:
  none: "0"
  full: "9999px"
spacing:
  unit: "4px"
  gutter: "20px"
  gutter-md: "32px"
  control: "44px"
  header: "64px"
  section: "48px"
  section-md: "64px"
  container: "1280px"
components:
  button-primary:
    backgroundColor: "{colors.heritage-crimson}"
    textColor: "#ffffff"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: "{spacing.control}"
    padding: "0 20px"
  button-primary-hover:
    backgroundColor: "{colors.crimson-deep}"
  button-ink:
    backgroundColor: "{colors.night-teal}"
    textColor: "{colors.ivory}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "10px 20px"
  button-ink-hover:
    backgroundColor: "{colors.crimson-deep}"
    textColor: "#ffffff"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.night-teal}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: "{spacing.control}"
    padding: "0 20px"
  button-curator:
    backgroundColor: "{colors.heritage-crimson}"
    textColor: "#ffffff"
    typography: "{typography.label-dense}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "8px 16px"
  filter-chip:
    backgroundColor: "{colors.surface-low}"
    textColor: "{colors.night-teal}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "8px 16px"
  filter-chip-active:
    backgroundColor: "{colors.heritage-crimson}"
    textColor: "#ffffff"
  hero-band:
    backgroundColor: "{colors.graph-teal}"
    textColor: "{colors.ivory}"
  card-curator:
    backgroundColor: "{colors.warm-panel}"
    textColor: "{colors.night-teal}"
    rounded: "{rounded.none}"
  input-field:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.night-teal}"
    rounded: "{rounded.none}"
---

# Design System: HeritageGraph

## Overview

**Creative North Star: "One Graph, Two Heritages"**

HeritageGraph is drawn from its brand sheet: a ring holding a teal hub, three crimson nodes for tangible heritage (monument, manuscript, vessel) and three gold nodes for intangible heritage (ritual lamp, music, oral tradition). The interface follows the same split. Heritage Crimson does all the action work, Graph Teal carries the ink and the bands that frame content, and Temple Gold appears only as a mark or accent. Everything rests on warm ivory in light mode and on Night Teal in dark mode. The palette is a deliberate replacement for the earlier neutral-black and oxblood archive look.

Both apps share one token set and one geometry. The public landing site (Persuade and Read) is calm and editorial: ivory pages, Cormorant Garamond SemiBold headings, Graph Teal hero and featured bands, square controls set in tracked Jost capitals. The curator app (Operate) is denser and built on shadcn/ui. It keeps the same colours, type and square corners, and adds status, medal, chart and atlas tokens for data work.

Depth comes from tone and 1px hairlines, never from shadows. Neutrals are tinted, warm ivory for surfaces and teal-grey for text. Pure grey and pure black never appear in the palette.

**Key Characteristics:**
- Crimson for action, teal for ink and bands, gold for marks only.
- Ivory ground in light mode, Night Teal ground in dark mode. Dark mode is designed as its own palette, not an inversion.
- Cormorant Garamond SemiBold for headings and display, Jost for prose and interface text, tracked uppercase labels on controls.
- Square, hairline, flat: no corner radius and no shadows in either app.
- A brand symbol drawn without its pictograms (use `detailed={false}` only for a deliberate plain mark).

## Colors

A three-colour brand (crimson, teal, gold) on warm ivory, with teal-tinted neutrals and a separate Night Teal palette for dark mode.

### Primary
- **Heritage Crimson** (heritage-crimson): primary buttons, links, focus rings, active filter chips, the "Heritage" half of the wordmark, the tangible nodes of the symbol. It is also the `accent-color` for native controls and the text caret. In light mode `--primary` and `--primary-fill` both resolve to it.
- **Crimson Deep** (crimson-deep): the hover and pressed fill for crimson buttons on the landing site (`--primary-container`), and the hover fill for the ink button. In dark mode the landing container is #a8372e.
- **Crimson on Dark** (crimson-on-dark): dark mode only. The `--primary-fill` for every filled crimson control under white text (`--primary-fill-foreground`), plus the symbol's crimson nodes, the wordmark and the curator `sidebar-primary`.
- **Crimson Lifted** (crimson-lifted): dark mode only. The dark `--primary`, reserved for text, links and focus rings on Night Teal, where it holds 4.5:1. It is never a button fill.

### Secondary
- **Graph Teal** (graph-teal): hero bands, featured bands and record headers on the landing site (`hero`), icons drawn on the page (`teal-ink`), the symbol's hub and connecting lines, and the "Graph" half of the wordmark. In dark mode, page icons and lines lift to Teal Lifted.
- **Hero Deep** (hero-deep): the start of the curator's hero gradient, which runs from Hero Deep into Graph Teal. The landing site's dark hero sits deeper still (#071d21), so the band stays darker than the page.
- **Teal Lifted** (teal-lifted): dark mode only. Symbol lines, page icons and the second chart series.

### Tertiary
- **Temple Gold** (temple-gold): the symbol's intangible nodes and hub star, small accent chips, and progress and timer rules. Gold is never used for body text.

### Neutral
- **Ivory** (ivory): the light-mode page ground and the surface of form fields. Also used for text on hero bands.
- **Night Teal** (night-teal): the foreground ink in light mode and the page ground in dark mode. On the landing site it is the fill of the search submit (the ink button) and of the active language toggle.
- **Warm Panel** (warm-panel): curator cards and popovers, one step lighter than the page.
- **Surface Low / Container / High** (surface-low, surface-container, surface-high): the landing site's stepped ivory surfaces. Low fills filter chips, tiles and the curator sidebar. High is the hover fill for quiet controls.
- **Teal Wash** (teal-wash): curator secondary buttons and badges.
- **Hover Fill** (hover-fill): the curator's quiet hover and selected background (shadcn `accent`). It is not a brand colour.
- **Teal Grey** (teal-grey): secondary text, metadata and table headers.
- **Outline** (outline): stronger strokes and quiet icon text on the landing site.
- **Hairline** (hairline): every 1px border and divider.
- **Input Stroke** (input-stroke): borders of form fields, darker than Hairline so fields read as editable.
- **Ivory Ink** (ivory-ink) and the **Night Surface** steps (night-surface-low, night-surface-container, night-surface-high, night-hairline): the dark-mode text, panels and borders, mirroring the light surfaces.

### Status and data (curator)
- **Error** (error) stays apart from crimson in hue and always comes with an icon or a message. **Warning** (warning) is an ochre advisory state from the gold family; it marks a caveat such as "unverified", not a failure. **Success** (success) is green, far from crimson.
- Charts run crimson, Graph Teal, **Chart Ochre**, **Chart Sea** and **Chart Plum** (chart-ochre, chart-sea, chart-plum), each with a lifted dark twin.
- Medal tokens (gold #8a6a1a, silver #66707a, bronze #8f6440, each with soft and on-soft pairs) are ordinal and always appear with a rank number. Atlas period colours are listed in the sidecar.

### Named Rules
**The Three Roles Rule.** Crimson acts, teal frames, gold marks. A crimson fill means "you can press this". A teal band means "this is a frame for content". Gold never carries text and never fills a control.

**The Fill and Text Split Rule.** Crimson has two tokens. `--primary` is for text, links and rings; `--primary-fill` with `--primary-fill-foreground` (white) is for every filled crimson surface. They match in light mode and split in dark mode (#ee8478 text, #c4463b fill). The curator app keeps shadcn primitives untouched: in dark mode its `--primary-foreground` is white and a utilities override redirects `.dark .bg-primary` (and its 90% hover) to `--primary-fill`.

**The Separate Night Rule.** Dark mode is its own palette on Night Teal. The hero gets darker, not lighter. A light value is never simply inverted.

**The Tinted Neutral Rule.** Surfaces are warm ivory and text is teal. Pure white appears only as text on crimson. Neither app uses pure black or a neutral grey.

## Typography

**Display Font:** Cormorant Garamond, 500 to 700 loaded, SemiBold (600) used (with Noto Serif Devanagari, then Georgia)
**Body Font:** Jost (with Noto Sans Devanagari, then system-ui)
**Label/Mono Font:** Jost for labels; Geist Mono for code and identifiers in the curator app

**Character:** A high-contrast Garamond set heavy enough to hold up on screen, paired with a geometric sans that keeps prose, controls and data plain and legible.

### Hierarchy
- **Display** (600, 2.25rem/2.75rem at -0.015em, rising to 3.5rem/4rem at -0.02em from 48rem): page titles and the hero heading.
- **Headline** (600, Cormorant Garamond): every h1 to h3, and decks or lead lines set at text-xl and larger. Long names and unbroken identifiers wrap anywhere rather than pushing the page sideways.
- **Wordmark** (600, tight tracking): "Heritage" in crimson and "Graph" in teal (ivory on dark), set as live text.
- **Body** (400, Jost, 0.9375rem/1.5rem on the landing site): all running prose at text-lg and below, including descriptions, captions and card copy. The curator app caps long prose at about 65ch (`reading-column`) and uses tabular figures wherever numbers line up.
- **Label** (500, 0.75rem/1rem, 0.14em, uppercase; 0.6875rem in the denser curator app): text on buttons and filter chips, metadata types, table headers, short status words. The `label-caps` utility sets its own family (`--font-sans`, Jost) so it never inherits a serif from its parent.

### Named Rules
**The Serif Threshold Rule.** Cormorant Garamond is for h1 to h3, display and decks at text-xl and up. Prose at text-lg and below is Jost, because the fine Garamond loses legibility at reading sizes.

**The SemiBold Serif Rule.** Cormorant Garamond is always set at 600 or heavier. Lighter weights are too fine on screen, so any element using the serif defaults to 600.

**The Devanagari Leading Rule.** Nepali text switches to the Noto Devanagari faces through the same font tokens, with taller leading (1.6 to 1.7) and no letter-spacing, so matras and conjuncts never collide.

## Layout

The landing site centres content in a 1280px container (`max-w-7xl`) with 20px side gutters, widening to 32px from the md breakpoint. Sections are padded 48px vertically, rising to 64px. The header is a sticky 64px bar with a hairline bottom border; its search appears only after the hero search scrolls out of view. Landing controls are 44px tall. Hero and featured bands run full width in Graph Teal, with the content inside them kept on the same container.

The curator app is a sidebar shell on a 4px spacing unit. The sidebar sits one ivory step below the page. Dense data views use hairline tables: label-style headers, 12px cell padding, a 1px rule between rows, and no banding. The Heritage Atlas uses its own three-column named grid around a central map.

## Elevation & Depth

The system is flat. The curator app sets every shadow token to an empty shadow (`0 0 #0000`) so ring utilities still compose, and its map controls, popups and atlas cards explicitly remove Leaflet's shadows. Depth comes from three things: stepped surface tones (Ivory, then Surface Low, Container and High; Warm Panel for curator cards), 1px Hairline borders, and Graph Teal bands that sit below the page in brightness. The only shadow-like effect is a text halo on map labels, which exists for legibility over map tiles, not for elevation.

### Named Rules
**The Hairline Rule.** A boundary is a 1px Hairline or a change of surface tone, never a drop shadow. Floating layers (popovers, menus, the chat panel) separate from the page with a border and an opaque background.

## Shapes

Geometry is square everywhere. The curator app sets `--radius: 0` and maps every Tailwind radius step to it; the landing site sets `radius-sm` through `radius-xl` to 0. Buttons, cards, dialogs, fields, chips, tiles, bands, atlas cards, map controls and popups all have square corners. `rounded-full` is unaffected and is the only curve in the system.

The brand's one recurring shape is the circle: the ring of the symbol, the graph nodes, atlas clusters and map markers. Small square swatches (6px teal bullets, gold and teal tag chips) carry the brand colours into lists.

### Named Rules
**The Square Rule.** Corners are 0 in both apps. A curve appears only as a full circle (nodes, markers, clusters, avatars), never as a softened rectangle.

## Components

### Buttons
Confident and flat. Text is set in tracked capitals and states change through fill colour alone.
- **Shape:** square in both apps.
- **Primary:** a `--primary-fill` crimson with white label text. On the landing site (Curator access, Contribute, the explore search submit, the chat launcher) it is 44px tall with 20px side padding (16px in the header) and deepens to `--primary-container` on hover. In the curator app (`archivalPrimaryButton` in `heritage_graph_ui/src/lib/shell-styles.ts`) it is 36px with 16px padding, label-caps text, and drops to 90% on hover.
- **Focus:** a 2px outline offset by 2px, in crimson or Night Teal, on the landing site. In the curator app it is a 3px ring at half strength.
- **Ink:** a Night Teal fill with ivory text that turns crimson on hover. It is used only for the hero search submit. The active language toggle shares the Night Teal fill as a selected state.
- **Outline:** a hairline border with no fill. On hover the border darkens to the foreground colour.
- **Curator variants:** secondary (Teal Wash), ghost (Hover Fill on hover), destructive (Error) and link (crimson, underlined on hover).

### Chips
- **Style:** filter chips use label text on Surface Low with a hairline border, and change to Surface High on hover.
- **State:** an active chip fills `--primary-fill` with white text. Tag chips are small solid swatches in gold or teal.

### Cards / Containers
- **Corner Style:** square in both apps.
- **Background:** Surface Low or High tiles on the landing site; Warm Panel in the curator app; Graph Teal for hero and context bands.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px Hairline.
- **Internal Padding:** 12 to 24px; atlas card header rows are 36px tall.

### Inputs / Fields
- **Style:** border only. A 1px Input Stroke border on an Ivory fill, no inner shadow, square corners. Placeholders are Teal Grey italic.
- **Focus:** the border switches to the foreground colour and gains a 1px inset outline. There is no glow and no halo.
- **Error / Disabled:** an invalid field keeps an Error border even while focused. Disabled controls drop to 50% opacity.

### Navigation
- **Landing header:** a sticky 64px ivory bar with a hairline bottom border. It carries the symbol (36px) and the wordmark, a search that fades in once the hero search has scrolled away, square 44px controls and a crimson "Curator access" button. Below the lg breakpoint, navigation moves into a drawer.
- **Curator sidebar:** one ivory step below the page. Hover and selected items fill with a darker ivory. The active primary item is crimson (Crimson on Dark in dark mode) with white text.

### Brand Symbol and Wordmark
- The symbol is a ring holding a Graph Teal hub with a gold star, three crimson nodes on the left and three gold nodes on the right. Its colours come from the `--brand-*` tokens, so it follows the theme.
- **Drawing rule:** the symbol is drawn with its pictograms at every size (the `detailed` drawing, now the default): fine strokes, gold nodes outlined on the page colour, and pictograms in the nodes. `detailed={false}` gives the plain mark with heavier 2.6 strokes and solid gold nodes. Below 32px (the browser tab) use favicon.svg. Where there is room (the footer) use `BrandLockup`: symbol, gold rule, wordmark and the tagline "Connecting people, culture, and history".
- Fixed-colour SVGs for use outside the apps live in `public/brand/` (horizontal logo light and dark, symbol, simplified symbol, wordmark).

### Browser Surfaces
- Text selection is a 24% crimson tint (`--brand-crimson`) over inherited text colour. The caret and native control accents are `--primary`. Scrollbars are a 35% teal line on a transparent track.

## Do's and Don'ts

### Do:
- **Do** keep crimson for things that act: buttons, links, focus, active filters, selection state.
- **Do** fill crimson controls with `--primary-fill` and `--primary-fill-foreground`; keep `--primary` for text, links and rings.
- **Do** frame content with Graph Teal bands carrying ivory text, and keep those bands darker than the page in dark mode.
- **Do** use Temple Gold only for marks, small chips and progress rules.
- **Do** set h1 to h3, display and text-xl-and-up decks in Cormorant Garamond at 600, prose at text-lg and below in Jost, and button, chip and table header text as tracked capitals (0.14em, weight 500).
- **Do** keep every corner square and separate surfaces with 1px hairlines and stepped ivory tones.
- **Do** use BrandMark as is (detailed) and favicon.svg below 32px; use BrandLockup in the footer.
- **Do** put `animated` on the header mark only (one per page). It orbits once and spotlights each node, plays on load and on hover or focus of the logo link via `replayBrandMotion`, never loops, and is off under reduced motion.
- **Do** take every colour from the theme tokens in globals.css and run `npm run check:contrast` in the curator app after changing a value.

### Don't:
- **Don't** set body text or labels in Temple Gold, or use gold as a button fill.
- **Don't** fill a button with dark-mode `--primary` (#ee8478); filled crimson is `--primary-fill`.
- **Don't** reuse light-mode crimson (#9e2b25) as text on Night Teal; use Crimson Lifted.
- **Don't** put drop shadows on cards, popovers or buttons.
- **Don't** round corners; the only curve is `rounded-full`.
- **Don't** use pure black, pure grey or untinted white surfaces; neutrals are teal or ivory.
- **Don't** set Cormorant Garamond below SemiBold, or use it for running prose at text-lg and below.
- **Don't** hand-draw a lockup; use BrandLockup.
- **Don't** let Error stand in for crimson, or show it without an icon or message.
