# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary (public landing site, `heritage_graph_landing`): the general public and students, in Nepal and abroad, who want to browse and learn about cultural heritage, country by country (Nepal first, with Turkish heritage being added): monuments, festivals, deities, people, guthis and rituals.

Secondary: researchers, developers, crawlers and agents who use the open data and API. Curators and contributors work in the separate main app (`heritage_graph_ui`), which is out of scope for the landing site.

## Product Purpose

HeritageGraph (CAIR-Nepal) digitally preserves and publishes Nepal's cultural heritage as linked open data (CIDOC-CRM). The landing site is its public, read-only face: an IMDB-style place to look up a heritage "title" and move between related people, places, events and traditions. Success is a visitor finding a record, understanding it, trusting where it came from, and following connections to the next one.

## Positioning

Sourced, open linked-data records. Every fact, image credit and relation is read from the published graph with its source and licence; the same data is open to crawlers, agents and developers. A general encyclopedia or image gallery could not truthfully claim this provenance-first, machine-readable model.

## Operating Context

- The landing site only reads the backend's public catalog (`/api/v1/cidoc/public/records/`); it has no data of its own.
- Only published, public-tier records appear. A relation shows only if its far end is also public.
- Record URLs are Wikidata QIDs where available, otherwise `hg-<kind>-<pk>`.
- Contributing and signing in happen in the main app, linked by URL.
- Imagery is hot-linked from Wikimedia Commons.

## Capabilities and Constraints

- **Strictly read-only.** Any change to data happens in the main app; the landing site never edits records and must not import curator code. (Confirmed by the user.)
- Documented in `documentation/deployment/LANDING_SITE.md`, to be treated as constraints until the user says otherwise:
  - Sections with no backend data do not render; no ratings, reviews, timelines, sensitivity notes or similar are invented.
  - Every image shows artist, source and licence.
  - Nepali names come from `labels["ne"]` and appear beside English names.
- Not built because there is no data: significance designations, conservation status, sensitivity notes, visitor reflections, 3D and deep-zoom viewers, curated collections. `/explore` filters by category and text only.
- Terminology: see `GLOSSARY.md` (public record id, catalog row, and others).

## Brand Commitments

Name: HeritageGraph, by CAIR-Nepal. Both apps follow the HeritageGraph brand sheet: Heritage Crimson, Graph Teal and Temple Gold on Ivory (Night Teal in dark mode), Cormorant Garamond and Jost, and the ring-and-hub symbol with its two-tone wordmark. Tokens are recorded in `DESIGN.md`; the brand rules are in `docs/en/guides/brand-and-theme.md`.

## Evidence on Hand

- Published catalog records from the backend, including the frozen Wikidata snapshot (structures, festivals, deities, people) with Commons images.
- No testimonials, usage numbers, press or visitor research have been supplied; none should be invented.

## Product Principles

1. Show only what the data holds; hide what it does not.
2. Provenance is visible: source, citation and licence travel with every fact and image.
3. Read-only and public: browsing and linking out, never editing.
4. Nepali and English are both first-class.
5. An outage or missing record must never look like a different failure (an outage is never a "not found").

## Accessibility & Inclusion

No formal standard has been stated. The site has a skip link, light and dark themes, and Nepali (Devanagari) text support; a target such as WCAG 2.2 AA is an open decision.
