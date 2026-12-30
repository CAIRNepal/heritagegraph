/**
 * Language lookups over the generated registry (tools/languages.yaml, ADR 0003).
 *
 * A copy of heritage_graph_ui/src/lib/languages.ts: change both together.
 *
 * Two kinds of language meet in the UI: the interface language (the next-intl
 * locale, always left-to-right) and the language a piece of record content is
 * written in. Content can be right-to-left (Ottoman Turkish in Arabic script),
 * so every element that shows record text in a language other than the page's
 * should carry the `lang` and `dir` that `contentLangProps` returns. The page
 * itself is never mirrored.
 */
import { LANGUAGE_REGISTRY, type LanguageEntry } from './languages.generated';

const BY_CODE = new Map(LANGUAGE_REGISTRY.languages.map((l) => [l.code.toLowerCase(), l]));

/** The registry entry for a BCP-47 tag, falling back to its primary subtag. */
export function findLanguage(code: string | null | undefined): LanguageEntry | undefined {
  if (!code) return undefined;
  const key = code.trim().toLowerCase();
  return BY_CODE.get(key) ?? BY_CODE.get(key.split('-')[0]);
}

/** Like `findLanguage`, but an unknown tag yields a left-to-right stand-in named by its code. */
export function languageInfo(code: string): LanguageEntry {
  return (
    findLanguage(code) ?? {
      code,
      name: code,
      native: code,
      script: 'Zyyy',
      dir: 'ltr',
      content: false,
      interface: 'none',
      normalizer: 'latin',
      wikidata: null,
      font: 'latin',
    }
  );
}

export function isRtl(code: string | null | undefined): boolean {
  return findLanguage(code)?.dir === 'rtl';
}

export function textDirection(code: string | null | undefined): 'ltr' | 'rtl' {
  return isRtl(code) ? 'rtl' : 'ltr';
}

/**
 * `lang` and `dir` for an element holding record text in `code`. With no code
 * the props are empty, so the text inherits the page's language.
 */
export function contentLangProps(code: string | null | undefined): { lang?: string; dir?: 'ltr' | 'rtl' } {
  if (!code) return {};
  return { lang: code, dir: textDirection(code) };
}

/** Languages a record's content can be written in, in registry order. */
export function contentLanguages(): LanguageEntry[] {
  return LANGUAGE_REGISTRY.languages.filter((l) => l.content);
}
