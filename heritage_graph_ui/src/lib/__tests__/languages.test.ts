import { describe, expect, it } from 'vitest';
import { locales, switchLocales } from '@/i18n/routing';
import { contentLangProps, findLanguage, isRtl, languageInfo } from '@/lib/languages';
import { LANGUAGE_REGISTRY } from '@/lib/languages.generated';

describe('interface locales', () => {
  it('match the registry: active and frozen load, only active are offered', () => {
    const loaded = LANGUAGE_REGISTRY.languages.filter((l) => l.interface !== 'none').map((l) => l.code);
    const active = LANGUAGE_REGISTRY.languages.filter((l) => l.interface === 'active').map((l) => l.code);
    expect([...locales].sort()).toEqual([...loaded].sort());
    expect([...switchLocales].sort()).toEqual([...active].sort());
  });

  it('are all left-to-right, since the interface is never mirrored', () => {
    for (const code of locales) expect(isRtl(code)).toBe(false);
  });
});

describe('content language props', () => {
  it('mark Ottoman Turkish in Arabic script right-to-left', () => {
    expect(contentLangProps('ota')).toEqual({ lang: 'ota', dir: 'rtl' });
  });

  it('keep the romanized Ottoman form left-to-right', () => {
    expect(contentLangProps('ota-Latn')).toEqual({ lang: 'ota-Latn', dir: 'ltr' });
  });

  it('fall back to the primary subtag and leave missing codes empty', () => {
    expect(findLanguage('TR-tr')?.code).toBe('tr');
    expect(contentLangProps(null)).toEqual({});
    expect(contentLangProps('ne')).toEqual({ lang: 'ne', dir: 'ltr' });
  });

  it('give unknown codes a left-to-right stand-in', () => {
    expect(languageInfo('xx').native).toBe('xx');
    expect(isRtl('xx')).toBe(false);
  });
});
