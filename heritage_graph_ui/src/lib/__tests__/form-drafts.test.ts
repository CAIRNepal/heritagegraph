// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock("idb-keyval", () => ({
  get: async (k: string) => store.get(k),
  set: async (k: string, v: unknown) => void store.set(k, v),
  del: async (k: string) => void store.delete(k),
  entries: async () => [...store.entries()],
}));

import { listOntologyFormDrafts } from "@/lib/ontology/form-drafts";

const P = "heritagegraph:ontologyFormDraft:v1:";
const draft = (formData: unknown, savedAt = "2026-12-01T00:00:00Z") => ({ formData, schemaVersion: null, savedAt });

beforeEach(() => {
  store.clear();
  window.localStorage.clear();
});

describe("listOntologyFormDrafts", () => {
  it("lists this user's filled drafts, newest first", async () => {
    store.set(`${P}me@x.org:festival:new`, draft({ name: " Indra Jatra " }));
    store.set(`${P}me@x.org:source:new`, draft({ title: "Wright 1877" }, "2026-12-09T00:00:00Z"));
    const found = await listOntologyFormDrafts("me@x.org");
    expect(found.map((d) => [d.classKey, d.title])).toEqual([
      ["source", "Wright 1877"],
      ["festival", "Indra Jatra"],
    ]);
  });

  it("skips untouched forms, edits, other users and unrelated keys", async () => {
    store.set(`${P}me@x.org:deity:new`, draft({}));
    store.set(`${P}me@x.org:person:new`, draft({ name: "", tags: [], __source: { citation: "", source: null } }));
    store.set(`${P}me@x.org:person:edit:12`, draft({ name: "Edit" }));
    store.set(`${P}other@x.org:person:new`, draft({ name: "Theirs" }));
    store.set("something-else", { a: 1 });
    expect(await listOntologyFormDrafts("me@x.org")).toEqual([]);
    expect(await listOntologyFormDrafts("")).toEqual([]);
  });

  it("includes drafts that fell back to localStorage", async () => {
    window.localStorage.setItem(`${P}me@x.org:guthi:new`, JSON.stringify(draft({ note: "x" })));
    expect((await listOntologyFormDrafts("me@x.org"))[0]).toMatchObject({ classKey: "guthi", title: "" });
  });
});
