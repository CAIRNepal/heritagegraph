# Spec for #96: authorised media delivery (access, rights, licensing, URL security, revocation)

Status: **DRAFT for approval. Nothing here is implemented.** Part of #92. Depends on #94 (record visibility) and #95 (anonymous-endpoint hardening; PRs #104, #105, #107, #108).

Every statement about the current code is tagged:
- **[V]** verified by reading the code on the #95 stack (`feat/95-3-data-source-tiers`, which includes #94).
- **[NV]** not verified (inferred, or lives outside the repository).

## 1. What exists today

### 1.1 Storage and upload
- Three file-bearing models: `Media.file` (`upload_to="heritage_media/"`), `DataSource.uploaded_file` (`sources/%Y/%m/`), and `Organization.logo` / `UserProfile.profile_image`. [V]
- `Media` is linked to exactly one of Submission, CulturalEntity or an ingestion contributor (`clean()`). It has `media_type`, `file`, `description`, `ocr_deferred` and **no rights, licence, visibility or access-tier field**. [V]
- Project uploads (`ProjectAssetViewSet.upload`) create a `Media` linked to the uploader and a `ProjectAsset` row. Validation: size limit, extension allow-list (jpg, jpeg, png, webp, pdf, mp3, mp4), content sniff via `python-magic` with a byte-signature fallback, and an extension/content mismatch check. [V]
- File names are Django's default storage names under the `upload_to` prefix (original basename, collisions suffixed with random characters); there is no UUID/unguessable path. [V for `upload_to`; NV for the exact on-disk name, which depends on Django's default storage behaviour]
- Rights today: the upload form accepts `copyright_note`, `source_institution`, `collection_name`; they are stored **only** in `UploadedDocument.provenance` and **only when `run_ocr` is true and the file is a document**. For plain image uploads the rights note is discarded. [V]
- `Project.license` exists with choices CC BY, CC BY-SA, CC BY-NC, CC0, ODbL; it is a project-level data licence, not a media licence. [V]
- Record-level sourced images: `MetaData.media` JSON list `[{url, file, descriptionUrl, license, licenseUrl, artist, source, retrieved}]` populated by authority imports (Wikidata/Commons). This is the only place per-image licence data exists. [V]

### 1.2 Serving
- Production sets `MEDIA_ROOT = BASE_DIR/"media"` and `MEDIA_URL="/media/"`. [V]
- **No route in `urls.py` serves `/media/`, and no `static(...)`/`serve` helper is used; WhiteNoise serves only static files.** [V by grep of urls.py and settings.] How `/media/...` is actually reachable in staging/production (a reverse-proxy rule, a volume mounted behind another server, or not at all) is **not defined in this repository**: Traefik config and compose files mount the `backend-media` volume but contain no media routing. [V that the config has none; NV for what the deployed environment does]
- If `/media/` is served by a proxy or file server straight from the volume, **there is no authorisation at all**: anyone with the URL can fetch the file, regardless of record visibility, publication status or tier. [NV, but follows from the above; must be confirmed against the deployed setup before relying on any of this spec]
- The only authenticated file endpoint found: `UploadedDocumentViewSet.asset` streams the file with `FileResponse` after `get_queryset()` scoping (authenticated; staff or the contributor of the linked submission/entity). [V] It serves with `inline` disposition and a `mimetypes.guess_type` content type, no `nosniff`. [V]
- Chunked uploads write under `MEDIA_ROOT/chunk_uploads/<uuid>/<filename>`. [V]

### 1.3 URLs handed out to clients
- `ProjectAssetSerializer.media_url` returns `file.url` (absolute) to anyone who can read the project assets. [V] The project asset list is scoped by project view permission. [V]
- `DataSource` serialises `uploaded_file` and the inline `iiif_manifest` (JSON) and `iiif_manifest_url`. After #95 slice 3, anonymous callers see only public-tier sources; the manifest endpoint uses the same queryset. [V]
- The generated IIIF manifest embeds the file URL of the upload. [V: `tasks.generate_iiif_manifest` builds from `iiif_manifest_url` or the stored file URL; line ~50]
- **RDF projection**: `museum_media.representation_triples_for_instance` emits `schema:image` triples (up to 8 per resource) containing absolute `/media/...` URLs of every `Media` row linked to the entity via revisions, **with no check of the record's visibility, the media's own state, or any licence**. Credit is hard-coded as "HeritageGraph contributor upload / See record provenance". [V]
- `_cidoc_upload_media_index()` is `@lru_cache(maxsize=1)`: a process-wide, never-invalidated index of media rows. A new, deleted or unpublished upload is not reflected until the process restarts. [V]
- Frozen demo corpus (`heritage-demo*.json`) supplies Wikimedia URLs by label match as a fallback image source. Out of scope here (decided in #95 item C) except that the fallback must not mask a revoked upload. [V]
- Frontend `resolveMediaSrc` rewrites `/media/...` to `NEXT_PUBLIC_API_URL + path`; `next.config.ts` allow-lists that host/path for `next/image`, which **caches optimised copies**. [V]

### 1.4 Access vocabulary already available (to reuse, not duplicate)
- Record visibility (`private`/`restricted`/`public`), `access_tier` (`public`, `org_only`, `community_only`, `sensitive_indigenous`), `status`, and the central `publication_policy` / `list_visibility.published_metadata_q`. [V]
- `public_scope.is_privileged`, `wrapper_record_public_q`, `scope_entities_for_user`. [V]
- `VisibilityAuditEvent` for visibility changes. [V]
- CARE labels (`care_labels`) and `care_validation` on records and DataSource. [V]

## 2. Gaps (security-relevant)
1. Direct `/media/` URLs are potentially unauthenticated [NV, high impact]. Unpublishing a record changes the API but not the file URL.
2. Anonymous RDF/SPARQL/export surfaces can publish media URLs of unpublished records. [V]
3. `Media` has no visibility, rights or licence; rights notes are dropped for non-OCR uploads. [V]
4. File names are guessable (original basename) and never rotate. [NV for exact on-disk name]
5. `lru_cache` media index never invalidates. [V]
6. Browser/proxy/`next/image` caches can retain a revoked file. [V for the `next/image` allow-list; NV for the proxy/CDN]
7. Serving headers: no `nosniff`, `inline` disposition of user-supplied PDF/media on the API origin. [V for `asset`; NV for the proxy path]

## 3. Principles (fixed by the approved decisions)
1. New media is **private by default**.
2. Public media requires **all** of: (a) its owning record is publicly visible under the central policy, (b) the file itself is marked public, (c) rights/licence checks pass.
3. Backend is the authority; the UI never decides.
4. Reuse existing mechanisms (central publication policy, `access_tier`, `VisibilityAuditEvent`, reviewer roles). No parallel ACL.
5. Project/org membership grants nothing yet (same temporary policy as #94).
6. Unpublishing revokes media access immediately on every surface, and the caching implications are documented.
7. Human rights review; no machine-derived licence is trusted.

## 4. Data model (proposal)

Add to `Media` (one migration, all with safe defaults):

| Field | Type | Default | Notes |
|---|---|---|---|
| `visibility` | `private` / `public` | `private` | Only two values for media. `restricted` is represented by the owning record's tier, not by a media state. |
| `rights_status` | enum: `unknown`, `owned_by_contributor`, `permission_granted`, `public_domain`, `licensed`, `restricted` | `unknown` | Contributor declares; reviewer verifies. |
| `licence` | choice (reuse `Project.LICENSE_CHOICES` values plus `PD-mark`, `all-rights-reserved`) and optional `licence_url` | blank | SPDX-style identifiers, same vocabulary as `Project.license`. |
| `rights_holder`, `attribution_text`, `source_institution`, `collection_name` | text | blank | Replaces the rights-in-OCR-provenance-JSON workaround. |
| `rights_verified_by`, `rights_verified_at` | FK user, datetime | null | Set by a reviewer. |
| `media_token` | UUID | random | Unguessable public identifier; storage path is never exposed. |

Backfill: every existing `Media` row becomes `private`, `rights_status=unknown`. Any existing `copyright_note` held in `UploadedDocument.provenance` is copied into `rights_holder`/`attribution_text` text for the reviewer to confirm, but **does not** make a file public. No fabricated rights metadata. Reverse migration drops the new fields (data loss limited to the new columns; files untouched).

Audit: media visibility/rights changes write the existing `VisibilityAuditEvent` pattern (new `target` kind or a sibling table; to be decided at implementation).

## 5. Eligibility to be publicly served

A file is served to an anonymous caller only if **all** hold:
1. `Media.visibility == public`.
2. Its linked record is public under the central policy: for `cultural_entity` links, `wrapper_record_public_q`; for the typed record, `published_metadata_q()` (visibility public, published status, tier public). For `submission`/ingestion-linked media (not tied to a published record): never public.
3. `rights_status` is `public_domain`, `licensed` with a recognised licence, or `owned_by_contributor`/`permission_granted` **and verified by a reviewer** (`rights_verified_at` set).
4. Not `restricted` rights status; `sensitive_indigenous`/`community_only`/`org_only` tier on the owning record or DataSource blocks public serving, consistent with record rules.
5. For DataSource files: the DataSource itself is `access_tier=public` (already enforced for listing in #95 slice 3) **and** the file has a verified rights status (same fields on the DataSource file, or shared via a common abstraction; decision Q5).

Only reviewers/staff (existing `is_privileged`) set `visibility=public` and verify rights, with audit. Owners may keep media private or request review. Accepting a record does not publish its media.

Private media is served only to its uploader, the owner of the record, and reviewers/staff. Project members get nothing (temporary policy).

## 6. Delivery design

**Single authorised endpoint**: `GET /media/<media_token>/` (name TBD), implemented as a DRF/Django view that:
1. Looks up by `media_token` (never by path); unknown, private-to-caller or ineligible → **404** (not 403, to avoid an existence oracle).
2. Evaluates section 5 for the caller on every request.
3. Streams via `FileResponse`, or hands off with `X-Accel-Redirect`/`X-Sendfile` to an **internal-only** location (decision Q3).
4. Sets `Content-Type` from the sniffed type stored at upload (not from the file name), `X-Content-Type-Options: nosniff`, `Content-Disposition` `attachment` for PDFs/audio/video unless an inline allow-list is approved, `Content-Security-Policy: sandbox`, and `Referrer-Policy: no-referrer`.
5. Cache headers: anonymous public: `Cache-Control: public, max-age=<short>`, with `ETag`; authenticated/private: `Cache-Control: private, no-store`; every response carries `Vary: Authorization, Cookie`.
6. Logs access (media token, caller class, outcome) for the revocation audit.

**Storage paths** are never returned. The raw `MEDIA_ROOT` must not be web-served: the deployment must remove any proxy rule or static route exposing `/media/` and the `backend-media` volume to the public web. [NV: must be inspected on staging/production; this is a hard prerequisite]

**Serializers**: replace every `file.url` exposure (`ProjectAssetSerializer.media_url`, DataSource `uploaded_file`, `museum_media._absolute_media_url`) with the authorised endpoint URL, emitted only when the caller is eligible. Anonymous serialisers omit the URL for ineligible files.

**Signed, expiring URLs** (optional, Q4): for private files a reviewer or owner views in the UI, issue short-lived signed URLs (Django `signing`, TTL of a few minutes) so that `next/image` and `<audio>` can load them without cookies. Signed URLs must not be cacheable by shared caches and must not be embeddable in RDF/exports.

**Existing endpoint**: `UploadedDocumentViewSet.asset` is brought under the same headers and eligibility helper (no second code path).

**IIIF**: the manifest embeds the authorised URL only for public eligible files; for others the manifest endpoint 404s for non-owners (already true for non-public DataSource tiers) and the stored manifest never embeds a raw `/media/` path. Existing stored manifests are regenerated (they currently embed raw URLs; [V]).

**Upload hardening** (extend `validate_project_asset_file`, no new framework): store the sniffed MIME; reject SVG/HTML/polyglots (already excluded by the extension list [V]); strip EXIF GPS from public images (Q6); randomised storage names (`<uuid>.<ext>`), keeping the original name only as metadata.

## 7. Revocation (unpublish)

Triggers: record unpublished or made private (the #94 `set-visibility` action), access tier raised, media set private, rights status changed to `restricted`/`unknown`, record or media deleted.

Required effects, all synchronous within the triggering request:
1. **Authorised endpoint** denies immediately (eligibility is evaluated per request).
2. **RDF/SPARQL/exports** stop emitting `schema:image`/media URLs for the record. This reuses the unpublish revocation of #95 slice 5 and the exports filter of slice 6; `museum_media` gets an eligibility filter and its `lru_cache` index is removed or invalidated on any `Media`/visibility change (currently never invalidated [V]).
3. **Token rotation on revoke** (recommended): setting a file private regenerates `media_token`, so previously shared public URLs stop working even if later republished and a cached copy of a URL can't be revalidated.
4. **Caches**:
   - Django: no response cache found [V], so nothing to purge.
   - Browser/shared caches: public responses use a short `max-age` (proposal 5 minutes) and `ETag`; residual exposure window = that TTL for clients that already hold the file. Accepted residual risk, to be approved (Q7). A file already downloaded by a third party cannot be recalled.
   - `next/image` optimiser cache: either `images.unoptimized` for media, a short `minimumCacheTTL`, or serve media through a Next route that re-checks (Q8). [V that it caches; NV for retention length in deployment]
   - CDN/proxy: none in the repo [V]; if one is introduced, a purge hook on revoke is required.
   - Oxigraph and generated dumps/deposits: media URLs inside previously generated dumps persist (same residual as #95 slices 5/6); URLs become dead via token rotation.
5. **Audit event** recording who revoked what and why.
6. Reverse (republish) never silently re-enables media: files need an explicit public decision again (default after revoke: private).

## 8. Rights and licensing workflow
1. Contributor uploads: media is private; the form asks for rights status, rights holder, licence and attribution (required to request publication; optional to store privately).
2. Contributor/owner requests publication of a file; the request surfaces in the existing reviewer queue (reuse, no new queue).
3. Reviewer verifies rights and sets `visibility=public` (audited). The review workspace's `publication` block gains a media section analogous to the record one (listing blockers: rights unknown, unverified, tier restricts, record not public).
4. Public display always shows attribution and licence; the RDF emits licence (`dcterms:license`) and rights holder alongside `schema:image` where public.
5. Authority-imported images (`MetaData.media` JSON, with licence) are treated as public-eligible only if their `license` is recognised, otherwise withheld from anonymous surfaces. Hot-linked external URLs are returned as is (we do not proxy them); Q9.
6. AI/OCR: OCR text derived from a file never makes the file public, and never inherits rights.

## 9. Test plan (for implementation, after approval)
- Authorisation matrix on the media endpoint: anonymous, member, owner/uploader, contributor, reviewer, staff × (private/public file, public/private/unpublished record, each tier, each rights status) → 200/404.
- Unpublish revokes: file 404 immediately; token rotated; `schema:image` absent from RDF/SPARQL/exports; manifest 404/clean; project/serializer URLs omitted.
- Raw path access: static/proxy config test or deployment check that `/media/` is not directly served.
- Headers: `nosniff`, disposition, `Vary`, cache-control per class.
- Upload: private default, rights fields stored for non-OCR uploads, randomised names, rejection cases.
- Migration: backfill to private, reversible, no file touched.
- Mutation checks as in #95 (remove each safeguard, confirm a test fails).
- `lru_cache` index regression: unpublish after the index was built still removes the URL.

## 10. Out of scope
Field/claim-level media visibility; watermarking; per-user sharing links beyond signed URLs; CDN introduction; bulk legal review of legacy files (human task); the frozen demo corpus (#95 item C); OCR accuracy.

## 11. Open decisions (need approval before implementation)
1. **Q1 (prerequisite, factual):** How is `/media/` served in staging and production today (proxy rule, volume mount, other)? If it is publicly served, closing it is a deployment change needing authorisation; until then no media-visibility guarantee holds.
2. **Q2:** Media state: two values (`private`/`public`) plus rights status as proposed, or reuse the full record visibility enum?
3. **Q3:** Delivery: Django `FileResponse` streaming (simple, heavier) vs `X-Accel-Redirect` behind an internal proxy location (needs infra support).
4. **Q4:** Signed expiring URLs for private viewing: include in the first slice, or later?
5. **Q5:** DataSource files: same rights fields on `DataSource`, or share through a common abstraction with `Media`?
6. **Q6:** Strip EXIF/GPS from public images by default (recommended: yes)?
7. **Q7:** Accept a short public cache window (proposal 5 minutes) as the residual revocation delay, or use no shared caching for media at all (`no-store`, higher load)?
8. **Q8:** `next/image` for media: bypass the optimiser, short TTL, or proxy through a re-checking route?
9. **Q9:** Externally hosted authority images (Wikimedia): link directly (can't be revoked by us) or never show them on anonymous surfaces unless the licence is recognised?
10. **Q10:** Which rights statuses count as "reviewer-verifiable" for publication; is `owned_by_contributor` enough with reviewer verification, or must there be documentary evidence?
11. **Q11:** Legacy media: all become private until a human reviews them (recommended), or may reviewers bulk-publish a vetted subset?
12. **Q12:** Token rotation on every revoke (recommended) vs only on rights restriction.
13. **Q13:** Sensitive-tier records' media: never publicly served, never signed-URL'd to non-curators (recommended).

## 12. Proposed slicing (after approval)
1. Verify and, if needed, close direct `/media/` exposure (deployment, Q1).
2. Model fields + backfill + review-workspace media blockers (private by default).
3. Authorised endpoint + headers + serializer URL replacement.
4. RDF/SPARQL/export media filters + `lru_cache` removal (aligned with #95 slices 5 and 6).
5. Revocation: token rotation, audit, cache notes.
6. Upload hardening and rights capture UI.

## 11a. Review decisions received, and the 13 questions for explicit resolution

**Principles already approved by the owner (not open any more):**
- Production `/media/` must not be directly public; prefer private object storage or a non-public filesystem volume.
- Access passes through an authorisation-aware endpoint; streaming or short-lived signed URLs are acceptable after authorisation.
- New uploads default to private.
- Publishing media needs an eligible public record **and** compatible rights.
- Unpublishing or restricting a record blocks subsequent media access.
- Internal provenance is preserved. AI-generated metadata stays unverified until human review.
- No implementation starts until each question below is explicitly resolved.

| # | Question | Proposed answer (awaiting explicit approval) | Status |
|---|---|---|---|
| Q1 | How is `/media/` served in staging and production today? | Factual; an operator must confirm. Whatever the answer, close any direct public exposure first (deployment change, needs authorisation). | **Open: needs operator input** |
| Q2 | Media states | Two values (`private`/`public`) plus a rights status; effective public access also requires the record to be published. | Proposed |
| Q3 | Delivery | Django streaming first (no infra change); revisit `X-Accel-Redirect` if load requires. | Proposed |
| Q4 | Signed URLs | Later slice; slice 3 ships authorised streaming only. | Proposed |
| Q5 | DataSource files | Share one rights/visibility abstraction with `Media`; DataSource tiers (#108) already gate listing. | Proposed |
| Q6 | EXIF/GPS | Strip from public renditions by default. | Proposed |
| Q7 | Revocation delay | No shared caching: `Cache-Control: private, no-store` for non-public, short `max-age` only for public media that is still eligible. | Proposed |
| Q8 | `next/image` | Bypass the optimiser for media, or proxy through a re-checking route. | Proposed |
| Q9 | External authority images | Never shown on anonymous surfaces unless the licence is recognised. | Proposed |
| Q10 | Reviewer-verifiable rights | Contributor-owned plus reviewer verification; third-party works need a documented licence. | Proposed |
| Q11 | Legacy media | All private until a human reviews them; no bulk publish without an audited reviewer action. | Proposed |
| Q12 | Token rotation | Rotate on every revoke. | Proposed |
| Q13 | Sensitive tier | Never served publicly, never given to non-curators. | Proposed |

Only Q1 is a factual unknown; the rest await an explicit yes/no or an alternative.
