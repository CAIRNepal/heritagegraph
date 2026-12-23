import { describe, expect, it } from 'vitest';
import { DATE_LONG, formatDate, formatDateTime, formatNumber, intlLocale } from '@/lib/format';

describe('formatting follows the interface locale', () => {
  const when = new Date(Date.UTC(2026, 11, 22, 12, 0, 0));

  it('writes Turkish month names and number grouping', () => {
    expect(formatDate('tr', when)).toBe('22 Ara 2026');
    expect(formatDate('tr', when, DATE_LONG)).toBe('22 Aralık 2026');
    expect(formatNumber('tr', 1234567)).toBe('1.234.567');
  });

  it('keeps English as it was', () => {
    expect(formatDate('en', when)).toBe('Dec 22, 2026');
    expect(formatNumber('en', 1234567)).toBe('1,234,567');
  });

  it('formats the frozen Nepali interface like English', () => {
    expect(intlLocale('ne')).toBe('en-US');
  });

  it('returns the fallback or the raw text for a value that is not a date', () => {
    expect(formatDate('en', 'not a date')).toBe('not a date');
    expect(formatDate('en', null)).toBe('');
    expect(formatDate('en', undefined, undefined, '-')).toBe('-');
    expect(formatDateTime('tr', 'nope', '?')).toBe('?');
  });
});
