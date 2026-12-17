import { describe, expect, it } from "vitest";

import {
  LICENSE_OPTIONS,
  MAX_PHOTOS,
  MAX_PHOTO_BYTES,
  buildPhotoForm,
  checkPhotos,
  parseRecordRef,
  photoEndpoint,
  proposedPhotosOf,
  type PhotoDraft,
  type SharedPhotoMeta,
} from "@/lib/record-photos";

function file(name = "a.jpg", type = "image/jpeg", size = 10): File {
  const f = new File([new Uint8Array(size)], name, { type });
  return f;
}

const draft = (over: Partial<PhotoDraft> = {}): PhotoDraft => ({
  file: file(),
  altText: "The roof from the courtyard",
  caption: "",
  ...over,
});

const meta: SharedPhotoMeta = {
  license: LICENSE_OPTIONS[0].value,
  credit: "Sita Shrestha",
  consentBasis: "own_work",
};

describe("parseRecordRef", () => {
  it("maps a public reference to its API resource", () => {
    expect(parseRecordRef("hg-deity-12")).toEqual({ ref: "hg-deity-12", kind: "deity", pk: 12, resource: "deities" });
    expect(parseRecordRef(" hg-structure-3 ")?.resource).toBe("structures");
    expect(parseRecordRef("hg-person-7")?.resource).toBe("persons");
  });

  it("refuses anything that is not a known local reference", () => {
    for (const bad of [null, "", "Q42", "hg-deity-", "hg-unknown-4", "hg-deity-4/../x", "HG-DEITY-4"]) {
      expect(parseRecordRef(bad)).toBeNull();
    }
  });

  it("builds the photos endpoint", () => {
    expect(photoEndpoint("https://api.example.org/", parseRecordRef("hg-ritual-9")!)).toBe(
      "https://api.example.org/api/v1/cidoc/rituals/9/photos/",
    );
  });
});

describe("checkPhotos", () => {
  it("accepts a complete proposal", () => {
    expect(checkPhotos([draft()], meta)).toEqual([]);
  });

  it("finds every problem the backend would refuse", () => {
    const problems = checkPhotos(
      [draft({ altText: " " }), draft({ file: file("x.gif", "image/gif") }), draft({ file: file("big.jpg", "image/jpeg", MAX_PHOTO_BYTES + 1) })],
      { license: "https://example.org/mine", credit: "", consentBasis: "" },
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        { kind: "alt", index: 0 },
        { kind: "type", index: 1 },
        { kind: "size", index: 2 },
        { kind: "credit" },
        { kind: "license" },
        { kind: "consent" },
      ]),
    );
  });

  it("needs at least one and at most the maximum number of photos", () => {
    expect(checkPhotos([], meta)).toContainEqual({ kind: "no_files" });
    const many = Array.from({ length: MAX_PHOTOS + 1 }, () => draft());
    expect(checkPhotos(many, meta)).toContainEqual({ kind: "too_many" });
  });
});

describe("buildPhotoForm", () => {
  it("sends files with per-photo alt text and captions in order, and shared rights once", () => {
    const form = buildPhotoForm(
      [draft({ file: file("one.jpg"), altText: " West gate ", caption: "Morning" }), draft({ file: file("two.png", "image/png"), altText: "Struts" })],
      { ...meta, credit: "  Sita Shrestha " },
    );
    expect(form.getAll("file").map((f) => (f as File).name)).toEqual(["one.jpg", "two.png"]);
    expect(form.getAll("alt_text")).toEqual(["West gate", "Struts"]);
    expect(form.getAll("caption")).toEqual(["Morning", ""]);
    expect(form.getAll("license")).toEqual([meta.license]);
    expect(form.getAll("credit")).toEqual(["Sita Shrestha"]);
    expect(form.getAll("consent_basis")).toEqual(["own_work"]);
  });
});

describe("proposedPhotosOf", () => {
  it("reads the photos a staged revision proposes", () => {
    const photo = { media_id: 4, sha256: "ab", rendition_path: "/x/", credit: "C" };
    expect(proposedPhotosOf({ _photos: [photo, { media_id: "no" }, null] })).toEqual([photo]);
  });

  it("is empty for any other change", () => {
    expect(proposedPhotosOf({ name: "Taleju" })).toEqual([]);
    expect(proposedPhotosOf({ _photos: "nope" })).toEqual([]);
  });
});
