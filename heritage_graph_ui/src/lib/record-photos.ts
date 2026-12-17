/**
 * Proposing photographs for a published record (backend: `apps/heritage_data/record_photos.py`).
 *
 * A record is addressed by its public reference `hg-<kind>-<pk>`, the same one
 * the public site and citations use. Photos go to review; once accepted they
 * appear on the record as a new published version.
 */

/** Public-catalog kind key -> CIDOC API resource (`/api/v1/cidoc/<resource>/`). */
export const PHOTO_RESOURCES: Record<string, string> = {
  structure: "structures",
  monument: "monuments",
  festival: "festivals",
  deity: "deities",
  person: "persons",
  guthi: "guthis",
  ritual: "rituals",
};

export const LICENSE_OPTIONS = [
  { value: "https://creativecommons.org/licenses/by-sa/4.0/", label: "CC BY-SA 4.0" },
  { value: "https://creativecommons.org/licenses/by/4.0/", label: "CC BY 4.0" },
  { value: "https://creativecommons.org/publicdomain/zero/1.0/", label: "CC0 1.0" },
  { value: "https://creativecommons.org/publicdomain/mark/1.0/", label: "Public Domain Mark 1.0" },
] as const;

export const CONSENT_OPTIONS = ["own_work", "licensed", "public_domain", "community_consent"] as const;
export type ConsentBasis = (typeof CONSENT_OPTIONS)[number];

export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface RecordRef {
  ref: string;
  kind: string;
  pk: number;
  resource: string;
}

/** `hg-deity-12` -> where to send photos for it; `null` for anything else. */
export function parseRecordRef(raw: string | null | undefined): RecordRef | null {
  const m = /^hg-([a-z]+)-([0-9]{1,12})$/.exec((raw ?? "").trim());
  if (!m) return null;
  const resource = PHOTO_RESOURCES[m[1]];
  if (!resource) return null;
  return { ref: m[0], kind: m[1], pk: Number(m[2]), resource };
}

export function photoEndpoint(apiBase: string, ref: RecordRef): string {
  return `${apiBase.replace(/\/$/, "")}/api/v1/cidoc/${ref.resource}/${ref.pk}/photos/`;
}

export interface PhotoDraft {
  file: File;
  altText: string;
  caption: string;
}

export interface SharedPhotoMeta {
  license: string;
  credit: string;
  consentBasis: ConsentBasis | "";
}

export type PhotoProblem =
  | { kind: "no_files" }
  | { kind: "too_many" }
  | { kind: "type"; index: number }
  | { kind: "size"; index: number }
  | { kind: "alt"; index: number }
  | { kind: "credit" }
  | { kind: "license" }
  | { kind: "consent" };

/** Everything the backend would refuse, found before uploading anything. */
export function checkPhotos(drafts: PhotoDraft[], meta: SharedPhotoMeta): PhotoProblem[] {
  const problems: PhotoProblem[] = [];
  if (drafts.length === 0) problems.push({ kind: "no_files" });
  if (drafts.length > MAX_PHOTOS) problems.push({ kind: "too_many" });
  drafts.forEach((d, index) => {
    if (!ACCEPTED_TYPES.includes(d.file.type)) problems.push({ kind: "type", index });
    if (d.file.size > MAX_PHOTO_BYTES) problems.push({ kind: "size", index });
    if (!d.altText.trim()) problems.push({ kind: "alt", index });
  });
  if (!meta.credit.trim()) problems.push({ kind: "credit" });
  if (!LICENSE_OPTIONS.some((o) => o.value === meta.license)) problems.push({ kind: "license" });
  if (!CONSENT_OPTIONS.includes(meta.consentBasis as ConsentBasis)) problems.push({ kind: "consent" });
  return problems;
}

/**
 * The multipart body: one `file` per photo, and per-photo alt text and caption
 * in the same order. Licence, credit and consent are sent once for all.
 */
export function buildPhotoForm(drafts: PhotoDraft[], meta: SharedPhotoMeta): FormData {
  const form = new FormData();
  for (const d of drafts) {
    form.append("file", d.file, d.file.name);
    form.append("alt_text", d.altText.trim());
    form.append("caption", d.caption.trim());
  }
  form.append("license", meta.license);
  form.append("credit", meta.credit.trim());
  form.append("consent_basis", meta.consentBasis);
  return form;
}

export interface PhotoProposalResult {
  status: "pending_review";
  entity_id: string;
  revision_number: number;
  photos: { media_id: number; sha256: string; width: number; height: number }[];
}

/** One photo of a staged photo change, as the backend stores it on the revision (`_photos`). */
export interface ProposedPhoto {
  media_id: number;
  sha256: string;
  license: string;
  license_label: string;
  credit: string;
  consent_basis: string;
  alt_text: string;
  caption: string;
  access_tier: string;
  width: number | null;
  height: number | null;
  rendition_path: string;
}

/** The proposed photos in a revision's data, or an empty list for any other change. */
export function proposedPhotosOf(data: Record<string, unknown>): ProposedPhoto[] {
  const raw = data["_photos"];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is ProposedPhoto =>
      !!p && typeof p === "object" && typeof (p as ProposedPhoto).media_id === "number",
  );
}
