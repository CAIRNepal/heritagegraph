# Design review checklist: Editorial Cultural Archive retheme (#40)

**Visual correctness is unverified until a human reviews these screens.** The build, lint, tests, `check:contrast` and `check:design` can only confirm token contrast pairs, leftover old-language classes and compile-time health. They cannot tell whether a screen looks right, whether text clips, or whether a map or print view is legible.

How to review: for every screen below, look at it in **light and dark** (toggle the theme), and for text-heavy screens also in the **Nepali locale** (`ne`). Tick each box only after looking. Note the screen and theme for anything that fails.

General things to look for everywhere: square corners (no leftover rounding except avatars, dots, pills, round icon buttons), no drop shadows or blur, 1px hairline borders, cinnabar used sparingly, Inter for UI and Newsreader for titles, readable text on every surface, visible keyboard focus.

## Known risks reported by earlier tickets (check these first)

- [ ] **Sidebar accent states are quiet.** The active and hover row fill is only about 1.25:1 against the sidebar (a floor chosen deliberately, not a WCAG pass). Confirm the active page is still obvious at a glance, and hover is visible, in light and dark. If not, the fix is a token change in `globals.css` (`--sidebar-accent`), then `npm run check:contrast`.
- [ ] **Status badges** now use `bg-<token>/10 text-<token>` (for example `bg-success/10 text-success`). Check pending / processing / completed / failed badges in My contributions, Projects, Pipeline and project history, in both themes: text must stay readable on the faint tint.
- [ ] **Hero gradient surfaces in dark.** `from-hero-from to-hero-to` banners carry white text. Check each hero (landing/home hero, dashboard banners, QR card backdrop) in dark: the gradient should still read as a deliberate surface, not a muddy block, and the text must be legible.
- [ ] **Field border uses the darker `--input` token** (inside `field-scope`, `border-color: var(--input)`). Check inputs, textareas and select triggers are clearly visible but not heavy against the page, in both themes. Focus should show a 1px foreground border plus inset outline, not a glow. Invalid should show the destructive border and stay red while focused.
- [ ] **Leaflet default rules vs flat overrides.** Leaflet ships its own popup, tooltip, zoom-control and attribution styles (rounded corners, shadows, white fills). Check the atlas and the heritage-museum map for leftover rounded or shadowed popups, tooltips, zoom buttons and attribution boxes.
- [ ] **Basemap invert filter in dark.** In dark mode the museum map's tile pane gets `invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.9)`. Check that land, water and labels stay legible and that markers (in a different pane) keep their true colours.
- [ ] **Devanagari clipping under serif titles.** In the Nepali locale, check page titles, card titles and record headings set in the serif face (Noto Serif Devanagari): matras, the headline stroke and conjuncts must not be clipped by tight line-height or overflow-hidden containers. Body line-height is raised to 1.7 under `body:lang(ne)`, but explicit `leading-*` utilities on titles can override it.
- [ ] **QR print colours.** Print preview of an entity QR code (print window uses hard-coded colours `#791c14`, `#57423f`, `#1b1b1e`, `#8a716e` on white, because it is a separate document without the app's CSS). Check the printed card is legible and the QR code itself is black on white with enough quiet zone, in both themes of the app (the print window should not depend on the theme).
- [ ] **Rank avatar `showGlow` is now a no-op.** The prop still exists on `RankAvatar` but no longer draws anything. Check the leaderboard and progression widgets: ranks should still be distinguishable by tier colour/ring alone, with nothing that looks like a missing effect.

## Screens

### 1. Login (`/auth/login`, and `/auth/error`)
- [ ] Light: layout, Google sign-in button (primary button style), headings, error state.
- [ ] Dark: same.
- [ ] Nepali: strings are not clipped, fonts are Devanagari faces, not a system fallback.

### 2. Dashboard shell: sidebar, header, dashboard home (`/dashboard`)
- [ ] Sidebar: default, **hover** and **active** rows are all distinguishable (see known risks), group headings, collapsed state, mobile drawer.
- [ ] Header/breadcrumbs: hairline beneath, no shadow or blur.
- [ ] Dashboard home: cards are flat hairline cards, hero banner readable, stat figures align (tabular).
- [ ] Command palette and user menu (popover surfaces, hover row).
- [ ] Each in light and dark.

### 3. Contribute form (for example `/contribute/entity`, `/contribute/projects`)
- [ ] Inputs, textareas, selects: border visible, placeholder italic and readable, **focus** (1px foreground border, no glow), **invalid** (destructive border, error text readable), disabled.
- [ ] Select dropdown content and options (popover surface, hover row).
- [ ] Tables in the flow (`hairline-table`): label-caps headers, row rules, no banding, numbers aligned.
- [ ] Primary and secondary buttons (solid carbon with cinnabar hover; outlined with hover border).
- [ ] Stepper/progress, validation summary, save/submit states.
- [ ] Light and dark; Nepali labels fit their fields.

### 4. Knowledge list and record page (`/knowledge/<domain>`, `/knowledge/<domain>/view/<id>`)
- [ ] List: data table (hairline rules, sticky header if present, sort/filter controls, pagination), cards, chips and badges.
- [ ] Record page: title in serif, label-caps eyebrows, reading-column prose width, field rows, relation chips, provenance badges, the record graph tab.
- [ ] Nepali locale: record titles and body in Devanagari faces; no clipping under serif titles (known risk).
- [ ] Light and dark.

### 5. Atlas (`/atlas`) and heritage museum map (`/heritage-museum`, Map lens)
- [ ] Era colours (early, Licchavi, transitional, Malla, Shah, undated) are distinguishable from each other and from the cinnabar accent, on the map, legend and any chips, in light and dark.
- [ ] Marker clusters (primary fill, card-coloured border), selection ring, link lines and their distance labels (halo text).
- [ ] Popups and the cluster pick list: flat, hairline border, no shadow, close button readable, tip matches the box (known risk: Leaflet defaults).
- [ ] Controls: zoom, layer/terrain switch, filters, search, kind/period filters.
- [ ] Dark basemap invert (known risk).
- [ ] Exhibit lens and record panel: whole photograph, label, sourced record panel, provenance tier badges.

### 6. Graph (`/graphview`, record graph, project graph, version viewer)
- [ ] Node and edge colours are the unchanged ontology data colours and remain legible on the new canvas background in both themes (canvas colours are literal, not tokenised).
- [ ] Toolbar, legend, side panels, node popups/tooltips: flat, tokenised.
- [ ] Selected/hover node states.

### 7. Community and stories (`/community`, `/stories`, leaderboard, progression)
- [ ] Community feed, comment threads, story reader (story tokens: panel, ink, rule, accent) and story index cards.
- [ ] Leaderboard rows, medal colours (gold/silver/bronze) on soft tints, rank avatars (see `showGlow` risk).
- [ ] Team page and about page: avatars may stay round; logos that use `dark:invert` still look right in dark.
- [ ] Light and dark; Nepali.

### 8. Dialogs, popovers, menus
- [ ] Dialog, sheet/drawer, alert dialog, popover, dropdown menu, tooltip, toast: flat, hairline border, no shadow, overlay dims without blur.
- [ ] **Fields inside portals** (dialog, sheet, drawer and popover content render in a portal outside any page-level `field-scope`, so app dialogs carry their own `field-scope` class; check no dialog with inputs was missed): inputs inside dialogs show the same border, focus and invalid treatment as on pages.
- [ ] Menu item hover row visible (accent on popover, floor 1.25).
- [ ] Light and dark.

### 9. Chat widget
- [ ] Launcher button (round icon button is allowed), open panel, message bubbles (user vs assistant clearly distinct), input field focus, sources/links, loading and error states.
- [ ] Light and dark; Nepali text in bubbles.

### 10. QR print (`/curation/qr-contributions`, entity QR code card)
- [ ] On-screen QR card: border, hero-tinted backdrop (10% opacity gradient) in both themes; QR is black on white in both themes.
- [ ] Print preview (known risk): colours, legibility, page fit, white background, no theme leakage.
- [ ] Downloaded QR image (white canvas fill) is scannable.

## Sign-off

- Reviewer:
- Date:
- Themes covered: light / dark
- Locales covered: en / ne
- Failures found (screen, theme, note):
