import { describe, expect, it } from "vitest";

import registry from "@/lib/ontology/registry.generated.json";
import { CONTRIBUTE_INTENTS, intentFieldKey, parseContributeIntent } from "@/lib/contribute-intent";

const fieldKeys = (key: string): string[] =>
  ((registry as unknown as { classes: Record<string, { fields: { key: string }[] }> }).classes[key]?.fields ?? []).map(
    (f) => f.key,
  );

describe("contribute intent", () => {
  it("accepts only known intents", () => {
    expect(parseContributeIntent("date")).toBe("date");
    expect(parseContributeIntent(" sources ")).toBe("sources");
    expect(parseContributeIntent("drop-table")).toBeNull();
    expect(parseContributeIntent(null)).toBeNull();
  });

  it("targets the matching field on a structure", () => {
    const keys = fieldKeys("structure");
    expect(intentFieldKey("date", keys)).toBe("was_produced_by_event");
    expect(intentFieldKey("place", keys)).toBe("place_coordinates");
    expect(intentFieldKey("sources", keys)).toBe("documented_in_source");
    expect(intentFieldKey("history", keys)).toBe("note");
    expect(intentFieldKey("photo", keys)).toBe("note");
    expect(intentFieldKey("edit", keys)).toBeNull();
  });

  it("lands every intent somewhere for each catalog kind", () => {
    for (const kind of ["structure", "monument", "festival", "deity", "person", "guthi", "ritual"]) {
      const keys = fieldKeys(kind);
      expect(keys.length).toBeGreaterThan(0);
      for (const intent of CONTRIBUTE_INTENTS) {
        if (intent === "edit") continue;
        expect(intentFieldKey(intent, keys), `${kind}/${intent}`).not.toBeNull();
      }
    }
  });
});
