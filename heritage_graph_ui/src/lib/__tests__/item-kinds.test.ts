import { describe, expect, it } from "vitest";

import { culturalEntityViewHref } from "@/lib/knowledge/cultural-entity-view-href";
import { djangoModelNameFromOntologyKey } from "@/lib/knowledge/cidoc-api-path";

describe("object, manuscript and document records", () => {
  it.each([
    ["HeritageObject", "object", "heritageobject"],
    ["Manuscript", "manuscript", "manuscript"],
    ["Document", "document", "document"],
  ])("opens a %s revision on its own page", (model, key, contentType) => {
    const revision = { data: { _cidoc_model: model, _cidoc_id: 7 } };
    expect(culturalEntityViewHref("entity-1", revision, "document")).toBe(`/knowledge/${key}/view/7`);
    expect(djangoModelNameFromOntologyKey(key)).toBe(contentType);
  });
});
