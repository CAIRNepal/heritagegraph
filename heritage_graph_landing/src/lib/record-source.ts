import type { HeritageCategory, HeritageRecord } from "./heritage-record";

export interface ListOptions {
  category?: HeritageCategory;
  limit?: number;
}

export interface SearchOptions {
  category?: HeritageCategory;
  limit?: number;
}

/**
 * Where heritage records come from. Components depend on this interface only;
 * the dummy implementation is replaced by the live API without touching them.
 */
export interface RecordSource {
  get(slug: string): Promise<HeritageRecord | undefined>;
  /** Editorially ordered, never by score. */
  list(options?: ListOptions): Promise<HeritageRecord[]>;
  /** Empty for queries under two characters; tolerant of case and diacritics. */
  search(query: string, options?: SearchOptions): Promise<HeritageRecord[]>;
  /** Records the given record points to, resolved; unknown slugs are dropped. */
  related(slug: string): Promise<HeritageRecord[]>;
}
