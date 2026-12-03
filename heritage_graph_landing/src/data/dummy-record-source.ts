import type { HeritageRecord } from "@/lib/heritage-record";
import type { ListOptions, RecordSource, SearchOptions } from "@/lib/record-source";

import { RECORDS } from "./heritage-dummy";

const MIN_QUERY_LENGTH = 2;

/** Lower-case and strip Latin combining marks; Devanagari marks are left intact. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function haystack(r: HeritageRecord): string {
  return fold([r.name, r.nameNe, r.transliteration, ...r.themes.map((t) => t.label)].join(" "));
}

function bySlug(slug: string): HeritageRecord | undefined {
  return RECORDS.find((r) => r.slug === slug);
}

export const dummyRecordSource: RecordSource = {
  async get(slug) {
    return bySlug(slug);
  },

  async list({ category, limit }: ListOptions = {}) {
    const items = category ? RECORDS.filter((r) => r.category === category) : RECORDS;
    return limit === undefined ? [...items] : items.slice(0, limit);
  },

  async search(query, { category, limit }: SearchOptions = {}) {
    const q = fold(query);
    if (q.length < MIN_QUERY_LENGTH) return [];
    const hits = RECORDS.filter(
      (r) => (!category || r.category === category) && haystack(r).includes(q),
    );
    return limit === undefined ? hits : hits.slice(0, limit);
  },

  async related(slug) {
    const record = bySlug(slug);
    if (!record) return [];
    return record.related.flatMap((s) => {
      const found = bySlug(s);
      return found ? [found] : [];
    });
  },
};
