# Citations and provenance

How HeritageGraph says where a record's information came from, how a record is cited, and what the public page shows when a source is taken down. Keep this page current when any of it changes.

## The principle

Every public record should show its evidence trail in one findable place, and that trail must never silently get shorter. If a source is removed, the page says it was removed (when and why) and keeps what it had cited. If a record has no source, the page says that instead of showing nothing.

## Data model (backend, `apps/cidoc_data/models.py`)

| Where | Field | Meaning |
|---|---|---|
| Every record (`MetaData`) | `source` (FK to `DataSource`) | The registered source behind the record |
| | `source_citation` (text) | A citation written on the record itself (book, interview, site visit) |
| | `field_sources` (JSON) | Provenance for single fields, e.g. `{"labels": "Wikidata Q123, retrieved ..."}` |
| `DataSource` | `name`, `citation`, `url`, `author`, `publication_year`, `language`, `source_type`, `license_iri` | What the source is |
| | `removed_at`, `removal_reason` | Set when the source is taken down (migration `0028`) |
| `HeritageAssertion` (a claim between records) | `source`, `source_citation`, `supporting_sources`, `confidence` | Evidence for one relationship |

A record "has a recorded source" when it has either `source` or `source_citation` (`has_recorded_source`). The `audit_provenance` command reports and can withdraw unsourced published records.

## Removing a source: do not delete it

`DataSource.delete()` would set `source` to NULL on every record that cites it, and the citation would vanish from the public page with no trace. So sources are **marked removed**, not deleted:

- Code: `source.mark_removed("reason")`.
- Django admin: select sources, then the action **Mark selected sources as removed**, then edit **Removal reason**.
- Result: the row stays; `removed_at` and `removal_reason` are set.

Hard deleting is still possible in the admin; the record then falls back to its inline `source_citation`, if any, and nothing says a source was removed. Avoid it.

## Public API (`GET /api/v1/cidoc/public/records/<id>/`)

`sources` is a list built by `public_catalog.sources_for`. Each entry:

```json
{
  "kind": "registered | inline",
  "id": "uuid or ''",
  "name": "Nepal Heritage Survey",
  "citation": "Survey of Kathmandu Valley, 1990.",
  "url": "https://example.org/survey",
  "author": "A. Author",
  "year": "1990",
  "source_type": "Published Source",
  "language": "English",
  "licence": "CC BY 4.0",
  "status": "active | removed",
  "removed_at": "2026-03-05T00:00:00+00:00 | null",
  "removal_reason": "why, or ''"
}
```

- A **removed** source keeps `name` and `citation` but its `url` is blank (what it pointed at was taken down).
- An **inline** citation (`kind: "inline"`) is the record's own `source_citation` when it is not already the registered source's citation.
- `field_provenance` is the record's `field_sources` as `{field: note}`.
- `license` is the data licence statement; `updated_at` is the revision date.

Older clients that read only `name`, `citation`, `url` keep working: those keys are unchanged.

## Landing site (`heritage_graph_landing`)

**Sources and provenance section** (`components/imdb/sections/SourcesSection.tsx`)

- Always on the record page, with a **Sources** link in the section bar. It sits after the catalogue.
- Each live source: title, citation, author, year, kind, language and licence, and an **Open the source** link (new tab, `rel="noopener noreferrer"`).
- Each removed source: a dashed box with a **Removed** badge, "This source has been removed on <date>. Reason: ...", and the citation it had, labelled as kept for provenance. No link.
- All sources removed: a notice that nothing currently supports the record.
- No sources at all: "No source has been recorded for this record yet."
- **Where individual fields came from** (from `field_provenance`; unknown field keys are shown, not dropped), then data licence, identifier and last-updated date.

**Hero**: the "Source" fact is always shown and links to `#sources`. It reads "No source recorded", "Source removed", or the source names, with a note when some (not all) were removed. Previously sources only appeared as a flat `·`-joined row inside the catalogue, and only if that section rendered.

**Cite this** (`ShareCite.tsx`, `lib/cite.ts`)

- Formats: APA, MLA, Chicago, BibTeX.
- Cites the **published version** on screen: its permanent address (`/heritage/<id>/v/<n>`), the record's **identifier** (Wikidata QID or local reference) with the version number (`[Record Q42, version 3]`), and the year that version was published. BibTeX adds a `version` field and a key per version. Access date is today. See [Photographs and versions](../contribution/RECORD_PHOTOS_AND_VERSIONS.md).
- A record the backend has no version for yet is cited as before: the page's own address and the revision year (from `updated_at`).
- Credits the evidence: `Data from: <active source names>.`, and `A source this record once cited has since been removed.` when that applies.
- Existing output is unchanged when none of the new inputs are given (covered by tests).

**Why the cite popover used to disappear behind the page.** The popover is `position: absolute` inside the hero, and the sticky section bar (`SubNav`, `z-30`) comes later in the page at the same level, so the bar painted over it. The cite container is now `relative z-[35]`: above the section bar (30), below the site header (40). Keep new popovers on that scale; do not put a `z-index` on the whole hero, which would then cover the sticky site header.

## Files

- Backend: `apps/cidoc_data/models.py` (`DataSource`), `migrations/0028_datasource_removal.py`, `public_catalog.py` (`source_entry`, `inline_source_entry`, `sources_for`), `admin.py`
- Landing: `src/lib/catalog-api.ts` (`ApiSource`), `catalog-mapping.ts` (`toCitation`, `toFieldProvenance`), `heritage-record.ts` (`SourceCitation`, `FieldProvenance`), `page-layout.ts` (`sources` section), `cite.ts`, `components/imdb/ShareCite.tsx`, `RecordHero.tsx`, `sections/SourcesSection.tsx`
- Tests: `apps/cidoc_data/test_public_sources.py`, landing `cite.test.ts`, `catalog-mapping.test.ts`, `page-layout.test.ts`, `sections/SourcesSection.test.tsx`

```
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.cidoc_data.test_public_sources
cd ../heritage_graph_landing && npm test
```

## Changing it

- **A new field on a source** (for example an access date): add it to `DataSource`, to `source_entry`, to `ApiSource`, `SourceCitation` and `toCitation`, then show it in `SourceItem`. Add it to the backend test.
- **A new citation style**: add it to `CitationStyle` and `CITATION_STYLES` in `lib/cite.ts`, handle it in `formatCitation`, add a test.
- **A new per-field label**: add it to `FIELD_LABELS` in `catalog-mapping.ts`; unknown keys are humanised automatically.

## Not covered yet

- **The curator app** (`heritage_graph_ui`) has its own provenance display (the museum record and story pages, `lib/heritage-museum/provenance-tier`). It does not yet show removed sources or the richer fields.
- **A removed record.** A record withdrawn from publication simply stops being served (404); it does not yet show a "this record has been removed" notice with its reason. Relations to unpublished records are dropped silently too.
- **Relation citations.** `relations[].source_citation` is in the API but not shown on the Connections list.
- **Hard deletes** of sources are not blocked (see above).
- **Source access date / archive link** (for example a Wayback snapshot) are not stored.
