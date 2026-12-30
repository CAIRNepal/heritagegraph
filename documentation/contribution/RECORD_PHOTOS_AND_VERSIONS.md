# Photographs and published versions

How a photograph is added to a record that is already published, how every published state of a record gets a version number, and how a citation names that version so it keeps meaning the same thing.

## Why it works this way

Records were reviewed and published without photographs, and people have already cited them. Adding a photo changes what a cited page shows. So a photo is never attached to a record directly:

1. Each photograph is stored once, as a permanent file with a SHA-256 checksum. It is never replaced; a better photo is a new file.
2. Adding photos is a change to the record, reviewed like any other edit.
3. Accepting a change records a new **published version** (1, 2, 3 ...). Each version keeps the record's fields and the exact list of photos it showed.
4. A citation names a version and links to that version's permanent address.

Nothing already published is altered: every record published before this feature has a version 1 holding its state at the time the migration ran.

## Adding photographs (contributors)

From a public record page with no photograph, **Add a photograph** opens the curator app at `/contribute/photos?record=hg-<kind>-<pk>`. Any signed-in contributor who has accepted the contributor terms can use it.

For each photo the form asks for:

| Field | Required | Notes |
|---|---|---|
| The file | yes | JPEG, PNG or WebP; at most 20 MB; at most 10 per request |
| What the photograph shows (alt text) | yes | Read aloud to people who cannot see the image; up to 500 characters |
| Caption | no | |
| Photographer or rights holder (credit) | yes | Shown under the photo exactly as written |
| Licence | yes | CC BY-SA 4.0, CC BY 4.0, CC0 1.0 or Public Domain Mark 1.0 |
| Why it may be published (consent basis) | yes | `own_work`, `licensed`, `public_domain` or `community_consent` |

Credit, licence and consent apply to every photo in one request; alt text and caption are per photo.

The photos are not public after upload. They wait for a reviewer, and the record keeps showing its current published version.

A request is refused when:

- the record is not published (`409`, `code: record_not_published`): add photos to a draft by editing it;
- the record already has a change waiting for review (`409`, `code: change_pending`): staging another change would replace the one under review;
- a file is not a JPEG, PNG or WebP image, is larger than `RECORD_PHOTO_MAX_BYTES`, or has more than `RECORD_PHOTO_MAX_PIXELS` pixels (`400`);
- licence, credit, consent basis or alt text is missing or not one of the allowed values (`400`, with one message per field).

## Reviewing photographs (reviewers)

A photo change appears in the review queue like any other edit. The review page shows a **Proposed photographs** panel with each image and its credit, licence, consent basis, description, access tier, size and checksum. The images are loaded with the reviewer's token, because pending photos are not public.

Check that each photo shows this record, that the credit and licence are right, and that publishing it respects the people and place shown, particularly for sacred material and the Kumari records.

- **Accept** publishes the photos as a new version of the record.
- **Reject** leaves the record and its versions as they were. The files stay in private storage and are never shown publicly.

A record published before sources were required can still receive photos: a change that only adds photos to a published record skips the "record names no source" check, because its facts do not change. Any other change still needs a source.

## Withdrawing a photograph (reviewers)

When consent is revoked or a photo turns out to show the wrong thing:

```
POST /api/v1/data/gallery-media/<media_id>/withdraw/
{"reason": "The family asked for its removal."}
```

Reviewers and staff only. A reason is required and is shown publicly. The photo disappears from **every** version, including versions already cited, and the record page says that a photograph was withdrawn and why. The version history itself is not rewritten (the version still lists the photo's ID and checksum), so a citation keeps resolving. The file is kept for the audit trail.

## Versions and citations (public site)

- The record page shows **Version N · published <date>** under the Share and Cite buttons, with a **History** list of every version and what changed in it.
- Every version has a permanent address: `/heritage/<id>/v/<n>`. An older version shows a notice ("You are reading version 2 of this record ... it has been updated since") with a link to the current one. Version pages are not indexed by search engines; their canonical URL is the record.
- **Cite this** names the version and links to its permanent address, in every style:

  ```
  Akash Bhairav [Record Q106766696, version 2]. (2026). HeritageGraph. https://<site>/heritage/Q106766696/v/2
  ```

  BibTeX gets a `version` field and a key per version (`heritagegraph_Q106766696_v2`), so a reference manager treats two versions as two works.

An older version restores the record's own fields and photo list. Links to other records and the assertions between them are shown as they are now.

## Photos without a photograph: the name tile

Where a record has no photo, cards and the record hero show a tile with the record's category icon and its full name, instead of initials (which turned names such as "Agni (fire deity)" into "A("). Tiles narrower than 6rem show only the icon, because every small thumbnail already has the name next to it.

## Privacy: what the public receives

A phone writes the place a photo was taken (GPS) and the camera model into the file. The public never receives the original upload. Three JPEG renditions are generated at upload, 500, 960 and 1600 pixels wide, re-encoded without that metadata, and only those are served. The original, with its metadata, is available to the uploader and to reviewers. The checksum in the public API is of the original.

## API

| Method and path | Who | What |
|---|---|---|
| `POST /api/v1/cidoc/<resource>/<pk>/photos/` | signed-in contributor | Multipart: `file` (repeatable), `alt_text`, `caption`, `license`, `credit`, `consent_basis`, optional `access_tier`. Returns `202` with the staged revision number and each photo's `media_id`, `sha256`, size. |
| `GET /api/v1/cidoc/public/records/<id>/` | anyone | Now includes `version` (`number`, `published_at`, `summary`, `photo_count`, `latest`, `is_latest`) and `withdrawn_media`. Uploaded photos in `media` carry `hosted: true`, `media_id`, `sha256`, `caption`, `alt`, `width`, `height`; their `url`, `medium_url` and `thumb_url` are **paths** on the API host. |
| `GET /api/v1/cidoc/public/records/<id>/versions/` | anyone | Every published version, newest first. |
| `GET /api/v1/cidoc/public/records/<id>/versions/<n>/` | anyone | The record as published in version `n`; `404` for a version that does not exist. |
| `GET /api/v1/data/gallery-media/<id>/derivatives/w{500,960,1600}.jpg/` | anyone, once the photo is in a published version | The public renditions. |
| `GET /api/v1/data/gallery-media/<id>/file/` | uploader, reviewers, staff | The original upload. |
| `POST /api/v1/data/gallery-media/<id>/withdraw/` | reviewers, staff | Withdraw a photo from every version. |

`<resource>` is the record type's API collection: `structures`, `monuments`, `festivals`, `deities`, `persons`, `guthis`, `rituals`.

Uploaded-photo URLs are paths because the landing site reads the API through an internal address (`API_INTERNAL_URL`) while visitors' browsers use the public one; the landing site prefixes them with `NEXT_PUBLIC_API_URL`.

An ordinary edit (`PATCH`) may keep, reorder or drop photo references in `media`, but a reference to a photo of another record is refused (`400`).

## Who sees a photo

| Viewer | Pending (not yet in a published version) | Published | Withdrawn |
|---|---|---|---|
| Anonymous, ordinary user | no | renditions, if the photo's access tier is `public` and the record is visible | no |
| The uploader | renditions and original | renditions and original | renditions and original |
| Reviewer, staff | renditions and original | renditions and original | renditions and original |

Hidden photos answer `404`, never `403`.

## Data model

- `heritage_data.Media` (existing gallery model) gained: `record_content_type` and `record_object_id` (the published record the photo depicts), `sha256`, `license`, `credit`, `caption`, `alt_text`, `consent_basis`, `width`, `height`, `uploaded_by`, `withdrawn_at`, `withdrawn_reason`, `withdrawn_by`, `created_at`, `updated_at`. A row with `record_object_id` set is a *record photo*; other gallery rows behave as before.
- `heritage_data.PublishedVersion` (table `published_versions`): `record_content_type`, `record_object_id`, `number` (unique per record), `entity` and `revision` (the review wrapper and accepted revision; null for version 1 of records published before this feature), `snapshot` (the record's columns as published), `media` (its photo list as published), `change_summary`, `published_at`, `published_by`. Rows are never edited.
- A record's `media` list (`MetaData.media`) holds photo references `{"media_id", "sha256", "kind": "upload"}` alongside the older Wikidata image entries, which keep their shape.
- Migration `heritage_data/0036_record_photos_and_published_versions` adds the fields and table and records version 1 for every published public-catalog record.

`accept_contribution` records a version after applying the accepted revision. Version numbers are consecutive per record: rejected proposals do not use one up (revision numbers, by contrast, count every proposal).

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `RECORD_PHOTO_MAX_BYTES` | 20 MB | Largest upload per photo |
| `RECORD_PHOTO_MAX_PIXELS` | 60,000,000 | Largest image, in pixels |
| `GALLERY_MEDIA_PRIVATE_ROOT` | (existing) | Where originals and renditions are stored; must be a private, persistent volume |

## Operations

- **After deploying:** `python manage.py migrate`. The migration records version 1 for published records. `python manage.py backfill_published_versions` does the same for any published record still without a version (for example one imported later without review); it is safe to run repeatedly. The container entrypoint runs it on start for the kinds added to the catalog later (places, traditions, iconography, events), so their records have a version 1 without a manual step.
- **Backups:** originals and renditions live under `GALLERY_MEDIA_PRIVATE_ROOT`; back it up with the database. A version refers to photos by ID and checksum.

## Files

- Backend: `apps/heritage_data/record_photos.py` (validation, storage, renditions, visibility, withdrawal), `record_versions.py` (versions, snapshots, backfill), `models.py` (`Media`, `PublishedVersion`, `accept_contribution`), `gallery_media.py`, `gallery_views.py`, `management/commands/backfill_published_versions.py`; `apps/cidoc_data/views.py` (`photos` action, photo-reference check), `public_catalog.py` (`media_items`, `withdrawn_media`, `version_info`, `versions`), `public_catalog_views.py`.
- Curator app: `src/app/(dashboard)/contribute/photos/`, `src/lib/record-photos.ts`, `src/components/curation/proposed-photos.tsx`, strings under `contributePhotos` and `reviewPhotos`.
- Landing site: `src/app/heritage/[slug]/v/[version]/page.tsx`, `components/imdb/RecordVersion.tsx`, `RecordHero.tsx`, `ShareCite.tsx`, `Poster.tsx`, `lib/cite.ts`, `catalog-api.ts`, `catalog-mapping.ts`.

## Tests

```
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.heritage_data.test_record_photos

cd ../heritage_graph_landing
npx vitest run src/lib/cite.test.ts src/components/imdb/Poster.test.tsx

cd ../heritage_graph_ui
npx vitest run src/lib/__tests__/record-photos.test.ts
```

On Windows, run vitest from PowerShell (`C:\...`), not Git Bash: a lowercase `c:/` working directory loads vitest twice and every suite fails with "Cannot read properties of undefined (reading 'config')".

The backend tests cover: proposing (storage, checksum, renditions, staged change, required fields, bad files, size limit, anonymous, unpublished record, change already pending, foreign photo references); visibility of pending, published and withdrawn photos; GPS and camera data removed from the renditions; acceptance creating consecutive versions; older versions keeping their own fields and photos; rejected proposals not using a version number; records published before versions existed; the backfill; and withdrawal (reviewers only, reason required, hidden in every version, history unchanged).

## Not covered yet

- **Adding photos to a draft** during the first contribution: the photos endpoint works on published records only.
- **Replacing or reordering photos** has no dedicated screen; reorder through an ordinary edit of `media`.
- **RDF**: photos are not projected into the knowledge graph (the registry projection skips `media` fields).
- **Withdrawal from the curator app**: withdrawal is an API call; there is no button yet.
- **Bulk import** of photos for many records (a CSV of record IDs and a folder of files) is not built.
