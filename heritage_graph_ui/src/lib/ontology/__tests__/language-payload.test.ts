import { describe, expect, it } from 'vitest';
import {
  buildOntologyFormPayload,
  cleanLanguageMap,
  cleanTranslationMap,
  mapCidocRecordToFormData,
} from '@/lib/ontology/ontology-edit-helpers';
import type { OntologyClass, OntologyField } from '@/lib/ontology/types';

const fields: OntologyField[] = [
  { key: 'name', label: 'Name', type: 'text', translatable: true },
  { key: 'description', label: 'Description', type: 'textarea', translatable: true },
];
const cls = { key: 'deity', fields } as unknown as OntologyClass;

describe('language state in the contribute payload', () => {
  it('sends content language, labels and translations without blanks', () => {
    const payload = buildOntologyFormPayload(fields, {
      name: 'Ayasofya',
      content_language: 'ota',
      labels: { tr: 'Ayasofya', en: '  ' },
      translations: { description: { tr: 'Eski bir yapı.', ne: '' }, note: {} },
    });
    expect(payload).toMatchObject({
      name: 'Ayasofya',
      content_language: 'ota',
      labels: { tr: 'Ayasofya' },
      translations: { description: { tr: 'Eski bir yapı.' } },
    });
  });

  it('sends nothing for a form that never touched languages', () => {
    const payload = buildOntologyFormPayload(fields, { name: 'x' });
    expect(payload).not.toHaveProperty('labels');
    expect(payload).not.toHaveProperty('translations');
    expect(payload).not.toHaveProperty('content_language');
  });

  it('sends an empty map when the last translation was removed', () => {
    expect(buildOntologyFormPayload(fields, { name: 'x', translations: {} }).translations).toEqual({});
  });

  it('round-trips what a record already has', () => {
    const form = mapCidocRecordToFormData(cls, {
      name: 'x',
      content_language: 'ota',
      labels: { ne: 'क' },
      translations: { description: { tr: 'y' } },
    });
    expect(form.content_language).toBe('ota');
    expect(form.labels).toEqual({ ne: 'क' });
    expect(form.translations).toEqual({ description: { tr: 'y' } });
  });

  it('cleans junk input', () => {
    expect(cleanLanguageMap(null)).toEqual({});
    expect(cleanLanguageMap([1])).toEqual({});
    expect(cleanTranslationMap({ a: 'x' })).toEqual({});
  });
});
