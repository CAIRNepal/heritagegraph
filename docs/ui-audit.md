# Landing app UI audit (Phase 1, before the design pass)

Scope: `heritage_graph_landing` (Next.js 15, Tailwind v4, no shadcn) at `main` commit 37f965b, after landing tickets #142 to #150 were merged (#151, SEO and accessibility, is not started). The root `UI_AUDIT.md` covers the main curator app (`heritage_graph_ui`) and is a separate, historical document.

## How this audit was done, and its limits

- Read from the code, plus computed WCAG contrast on the tokens in `src/app/globals.css`.
- **No screenshots were taken.** Playwright is not installed in this environment, so there are no baseline images at 1440, 768 or 390 px. Layout, overflow and visual-feel findings below are inferred from class names and structure and need a visual pass.
- **The named skills were not available** (taste-skill, impeccable, frontend-design, interface-design and the rest are not installed in this session), so the taste-skill and `/impeccable critique` steps were done by hand.
- Real content: there are no real images yet. Every record uses dummy data (`src/data/heritage-dummy.ts`) and gradient placeholder tiles.

## 1. What makes the UI feel generic, ranked by impact

1. **No real imagery.** Every poster, gallery item, portrait and thumbnail is a gradient tile with initials (`src/components/imdb/Poster.tsx`). For an image-led heritage product this is the single biggest reason it reads as a template. Everything else is secondary until real, credited photographs exist.
2. **The hero is an IMDb copy, not a heritage layout.** `RecordHero.tsx` and the home banner in `HomeRails.tsx` are a dark block with a poster, a wide still and count tiles. It has no object-first framing, no neutral mat, and text sits on the image (`Poster.tsx` caption bar). The brief says not to put text over the object.
3. **Palette drift from the target.** Surfaces are lavender-tinted (`--background #fbf8fc`, `--surface-low #f6f2f7`), not parchment. There is no antique-gold token, so section accent bars are maroon (`border-accent` in `TitlePage.tsx` / `SectionFrame.tsx`). The maroon, near-white and lavender combination looks like a default theme, not an archive.
4. **Uniform card-and-rail rhythm.** Home is hero, search, banner, four identical horizontally scrolling poster rails, then two callouts. Every rail uses the same 2:3 poster card (`HomeRails.tsx`), so nothing has visual hierarchy.
5. **Typography is Newsreader plus Inter.** The serif is good; Inter as the only sans is the default look. There are no tabular numerals on dates or accession numbers, and Nepali (Devanagari) is not set up with a font (`lang="ne"` is used in the hero, but `layout.tsx` loads Latin subsets only), so it falls back to a system face.
6. **Near-zero motion and no hover/focus polish.** Only 3 `transition`/`animate` usages across the app; the drawer, lightbox, accordion and sticky header have no deliberate motion. `prefers-reduced-motion` is honoured in one place only (`RelatedCarousel.tsx`).
7. **Two record page designs coexist.** The old `/view/[resource]/[id]` page (plain layout, raw `<img>`) is still the link target from `ExploreView.tsx` and `FeaturedRecords.tsx`, while the new `/heritage/[slug]` page is the rich one. Users reach a different design depending on where they click.

## 2. Inconsistencies, with paths

| Issue | Where |
|---|---|
| Hex-free (good), but arbitrary sizes: `text-[10px]` and `text-[11px]` are below a readable minimum | `components/Footer.tsx:96`, `components/imdb/Poster.tsx:28` |
| `max-w-[65ch]` / `max-w-[60ch]` repeated 12 times instead of one measure token | `app/page.tsx`, `app/api/page.tsx`, `app/view/[resource]/[id]/page.tsx`, `components/imdb/RecordHero.tsx`, `TitlePage.tsx`, `sections/ContextSection.tsx`, `components/landing/ContributeCallout.tsx`, `components/api-docs/EndpointCard.tsx` |
| Section heading frame defined twice (a local `SectionFrame` in `TitlePage.tsx` and another in `sections/SectionFrame.tsx`) | `components/imdb/` |
| Hero uses `opacity-70/80/90` on white text for hierarchy instead of tokens | `RecordHero.tsx`, `HomeRails.tsx` |
| Dark block colour is the `tertiary` token, whose meaning flips between themes (dark brown in light mode, light beige in dark mode), so every hero is a different visual weight per theme | `app/globals.css`, `RecordHero.tsx:27`, `HomeRails.tsx:47`, `ContextSection.tsx:102` |
| Buttons have no shared definition: primary, outline and text buttons are re-styled inline in each component | `RecordActions.tsx`, `ShareCite.tsx`, `RecordSidebar.tsx`, `Footer.tsx`, `ContributeCallout.tsx` |
| Radius is globally forced to 0 (`--radius-*: 0` in `globals.css`), but circular avatars in `TitlePage.tsx` / `PeopleSection.tsx` bypass it with an arbitrary `[border-radius:9999px]` | `globals.css`, `components/imdb/` |

## 3. Accessibility problems already visible

Contrast was computed on the tokens (WCAG AA needs 4.5:1 for text and 3:1 for UI):

| Pairing | Ratio | Result | Where |
|---|---|---|---|
| `text-outline` `#8a716e` on `--background` (light) | 4.27 | **Fails AA** for small text | 9 uses, e.g. `Poster`, `ContextSection`, `Reflections` |
| `text-outline` on `--surface-low` (light) | 4.06 | **Fails AA** | cards and sidebar |
| `text-accent` on `bg-tertiary` (light mode) | 1.44 | **Fails badly** | "Up next" label `HomeRails.tsx:58`; significance badges `RecordHero.tsx:76` |
| `text-accent` on `bg-tertiary` (dark mode) | about 1.0 | **Fails badly** (the two colours are nearly identical) | same two places |
| `--border` `#dec0bb` on `--background` | 1.61 | Fails 3:1 for borders that define inputs and controls | search select, form fields, card edges |
| White at 70% on `tertiary` (light) | 6.14 | Passes | hero meta text |

Other findings:

- **No skip-to-content link** anywhere (`app/layout.tsx`, `components/header/Header.tsx`).
- **No page metadata beyond a title** on record pages: no Open Graph, Twitter, canonical, or JSON-LD (no `ld+json` anywhere in `src`). No `BreadcrumbList` or `FAQPage` schema even though both sections exist.
- **`lang="en"` on `<html>`** with Nepali strings: the hero marks `lang="ne"` on the name, but search suggestions and the language toggle do not mark Nepali text.
- **Old record page** uses `<img>` with `alt={name}` repeated for every media item and `eslint-disable` for `no-img-element` (`app/view/[resource]/[id]/page.tsx:103`); no width/height, so layout shift.
- **Placeholder images announce as `role="img"` with captions as labels**, which is fine now but will need real alt text (describe the object) when photos arrive.
- **Interactive pieces verified only by unit tests**, never in a browser: drawer focus trap, combobox, lightbox, carousel, scroll-spy. They need a keyboard-only walkthrough.
- Positives: 79 `aria-*` attributes in use, semantic landmarks, heading structure per section, visible focus handled by browser defaults (no custom ring yet), `lang` set on the document.

## 4. Current structure against the Phase 3 target

| Target | State |
|---|---|
| 3.1 Header: sticky, hamburger drawer, scope search with suggestions, collection badge, sign in, language | **Built** (`components/header/*`, `MenuDrawer`, `SearchCombobox`, mobile sheet). Missing: skip link, **shrink on scroll**, account menu (only a Sign in link), `/` shortcut is built but untested in a browser. Saved link goes to `/explore?saved=1`, which Explore ignores. |
| 3.2 Sub-nav: breadcrumb, scroll-spy anchors, Share, Cite | **Built** (`SubNav`, `ShareCite`, `lib/cite.ts`). Missing: `BreadcrumbList` schema. Cite opens a panel, not a popover with focus handling to verify. |
| 3.3 Object hero | **Partly built.** Title, facts, significance and conservation badges, counts, themes, summary, key people, where-to-see-it, Save and Mark as visited are there. Missing: a real viewer (deep zoom, 3D are labelled placeholders), "Add to a list" split button, hero layout is IMDb-shaped (see 1.2). |
| 3.4 Main column (15 sections) | **Built** for all 15 with data-driven hiding (`lib/page-layout.ts`). Gaps: "Read full essay" has no destination; theme links go to `/explore?q=` which Explore does not read; no section is verified visually. |
| 3.5 Sidebar | **Built with placeholders** (`RecordSidebar.tsx`). |
| 3.6 Footer | **Built** (`Footer.tsx`, `RecentlyViewed.tsx`). Unverified: link columns collapsing to accordions on mobile (not seen in the code), newsletter form is a placeholder to `/coming-soon`. |
| 3.7 Search results page | **Thin.** `components/explore/ExploreView.tsx` has category tabs, a free-text query, newest/name sort (name sorts the current page only, since the API has no sort) and a card grid. Missing: facets (period, region, material, type, institution, has-3D, licence), grid/list toggle, active-filter chips, result count prominence, a designed no-results state. It also links to the old record page. |
| Home | Hero, search, banner plus rails, provenance, contribute callout. Needs an object-led composition (see 1.4). |

## 5. Things Phase 2 must settle before any restyle

1. **Tokens, not hex**: replace the lavender surfaces with a parchment/ink set, add a gold accent token, and fix the contrast failures above. Decide whether `tertiary` stays the "dark block" colour (and make it constant across themes) or is retired.
2. **Whether to keep radius 0** (current) or move to the brief's 2 to 6 px; the circular avatars need an explicit token either way.
3. **Fonts**: confirm a Devanagari-capable family for Nepali, and a sans other than Inter.
4. **Imagery pipeline**: no restyle will look right without real, credited photographs. Which records get real images first, and where do they come from (Wikimedia Commons, the archive)?
5. **Retire or redirect the old `/view/[resource]/[id]` route** so there is one record design.
6. **Screenshots**: install Playwright (or approve it) so every later phase has before/after images.

## Needs from you

- Approval to install Playwright and browsers in the landing app's dev tooling, or a different way to capture screenshots.
- Whether the audit scope should also include the main curator app's public pages (`heritage_graph_ui/src/app/(site)`), which share this landing look.
- Whether the skills listed in the brief can be installed in this environment; otherwise Phases 2 to 6 proceed manually without them.
