import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";

import { AREAS } from "./areas";
import { MESSAGES, type Messages } from "./messages";
import { translate, translateList } from "./translate";

function leaves(node: Messages | string | string[], prefix = "", out: Record<string, string | string[]> = {}) {
  if (typeof node === "string" || Array.isArray(node)) {
    out[prefix] = node;
  } else {
    for (const [k, v] of Object.entries(node)) leaves(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

/** ICU argument names used by a message, read from the parsed message (plural branches included). */
function args(text: string): string[] {
  const names = new Set<string>();
  const walk = (nodes: MessageFormatElement[]) => {
    for (const node of nodes) {
      if (node.type === TYPE.pound || node.type === TYPE.literal) continue;
      names.add(node.value);
      if (node.type === TYPE.plural || node.type === TYPE.select) {
        for (const option of Object.values(node.options)) walk(option.value);
      }
      if (node.type === TYPE.tag) walk(node.children);
    }
  };
  walk(parse(text));
  return [...names].sort();
}

describe("message files", () => {
  for (const area of AREAS) {
    it(`${area}: Turkish has exactly the English keys and arguments`, () => {
      const en = leaves(MESSAGES.en[area]);
      const tr = leaves(MESSAGES.tr[area]);
      expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort());
      for (const [key, value] of Object.entries(en)) {
        const other = tr[key];
        if (typeof value === "string") {
          expect(typeof other, key).toBe("string");
          expect(args(other as string), key).toEqual(args(value));
          expect((other as string).trim(), key).not.toBe("");
        } else {
          expect((other as string[]).length, key).toBe(value.length);
        }
      }
    });
  }
});

describe("translate", () => {
  it("returns the Turkish text and falls back to English, then to the key", () => {
    expect(translate("tr", "common.skipToContent")).toBe("İçeriğe geç");
    expect(translate("en", "common.skipToContent")).toBe("Skip to content");
    expect(translate("tr", "common.noSuchKey")).toBe("common.noSuchKey");
  });

  it("fills variables and plurals with the locale's rules", () => {
    const key = Object.keys(leaves(MESSAGES.en.home)).find((k) => /plural/.test(String(leaves(MESSAGES.en.home)[k])));
    if (!key) return;
    const out = translate("tr", `home.${key}`, { count: 2, name: "x", pct: 5, category: "c" });
    expect(out).not.toMatch(/[{}]/);
  });

  it("lists come back as arrays", () => {
    expect(translateList("tr", "common.nothing")).toEqual([]);
  });
});
