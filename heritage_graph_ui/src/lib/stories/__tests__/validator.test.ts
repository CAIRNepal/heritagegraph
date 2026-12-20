import { describe, expect, it } from 'vitest';

import { checkChapter, type PacketLike } from '../validator';
import { isLocalUrl, chapterPrompt } from '../local-narrator';
import { spokenYears, rankVoices } from '../speech';
import type { PlanReply } from '../api';

const PACKET: PacketLike = {
  subject: { ref: 'hg-monument-1', label: 'Nyatapola', class: 'Monument' },
  facts: [
    { id: 'f1', p: 'attribute', label: 'Built', value: '1702', confidence: 'certain' },
    { id: 'f2', p: 'commissioned_by', dir: 'out', o: 'hg-person-2', o_label: 'Bhupatindra Malla', confidence: 'certain' },
    { id: 'f3', p: 'dedicated_to', dir: 'out', o: '', o_label: 'Siddhi Lakshmi', confidence: 'likely' },
  ],
  sources: [],
};
const s = (text: string, ...facts: string[]) => ({ text, facts });
const run = (...sentences: ReturnType<typeof s>[]) => checkChapter({ title: 'x', sentences }, PACKET);

describe('validator (mirrors apps/stories validator tests)', () => {
  it('passes a good chapter and renders mentions from ids', () => {
    const r = run(s('{{hg-person-2|Bhupatindra Malla}} commissioned the temple in 1702.', 'f1', 'f2'));
    expect(r.ok).toBe(true);
    const seg = r.segments[0];
    const m = seg.mentions[0];
    expect(seg.text.slice(m.start, m.end)).toBe('Bhupatindra Malla');
    expect(seg.text).not.toContain('{{');
  });

  it.each([
    ['no fact', s('Nyatapola stands there.')],
    ['unknown fact', s('Nyatapola stands there.', 'f9')],
    ['unknown mention', s('{{hg-person-9|Someone}} built it in 1702.', 'f1')],
    ['wrong name', s('{{hg-person-2|Bhupatindra}} built it in 1702.', 'f1', 'f2')],
    ['invented year', s('Nyatapola was built in 1708.', 'f1')],
    ['number not cited', s('It has 5 roofs.', 'f1')],
    ['unhedged likely', s('Nyatapola is dedicated to Siddhi Lakshmi.', 'f3')],
    ['banned word', s('Nyatapola is a timeless temple built in 1702.', 'f1')],
    ['superlative', s('Nyatapola is the tallest temple, built in 1702.', 'f1')],
    ['invented name', s('It was designed by Rajesh Sharma in 1702.', 'f1')],
    ['html', s('Nyatapola <b>stands</b> there in 1702.', 'f1')],
    ['link', s('See http://x.org for Nyatapola in 1702.', 'f1')],
    ['too long', s('Nyatapola ' + 'stands tall '.repeat(40), 'f1')],
  ])('rejects: %s', (_name, sentence) => {
    expect(run(sentence).ok).toBe(false);
  });

  it('accepts a hedged likely fact', () => {
    expect(run(s('Records suggest Nyatapola is dedicated to Siddhi Lakshmi.', 'f3')).ok).toBe(true);
  });

  it('allows a gap sentence only when given', () => {
    const gap = 'No record we hold names the carpenters.';
    expect(checkChapter({ sentences: [s(gap)] }, PACKET, [gap]).ok).toBe(true);
    expect(checkChapter({ sentences: [s(gap)] }, PACKET, []).ok).toBe(false);
  });

  it('rejects shapes that are not sentences', () => {
    for (const out of [null, [], { sentences: 'x' }, { sentences: [] }, { sentences: [1] }]) {
      expect(checkChapter(out, PACKET).ok).toBe(false);
    }
  });
});

describe('speech', () => {
  it('reads years as speech does', () => {
    expect(spokenYears('in 1702.')).toBe('in seventeen oh two.');
    expect(spokenYears('in 1850')).toBe('in eighteen fifty');
    expect(spokenYears('in 1900')).toBe('in nineteen hundred');
    expect(spokenYears('in 2005')).toBe('in two thousand oh five');
  });
  it('ranks English voices first', () => {
    const v = rankVoices([
      { lang: 'fr-FR', name: 'a' },
      { lang: 'en-US', name: 'b', localService: true },
      { lang: 'en-GB', name: 'c', localService: true },
    ]);
    expect(v.map((x) => x.name)).toEqual(['c', 'b', 'a']);
  });
});

describe('browser-direct narrator', () => {
  it('only talks to the visitor machine or private network', () => {
    expect(isLocalUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalUrl('http://192.168.1.5:1234/v1')).toBe(true);
    expect(isLocalUrl('https://api.openai.com/v1')).toBe(false);
    expect(isLocalUrl('http://169.254.169.254/')).toBe(false);
    expect(isLocalUrl('javascript:alert(1)')).toBe(false);
  });
  it('builds the same chapter message the server does', () => {
    const plan = {
      plan: { lens: 'default', length: 'standard', gaps: [], beats: [{ beat: 'making', title: 'Who made it', facts: ['f2'] }] },
      packet: { subject: { ref: 'hg-monument-1', label: 'Nyatapola', class: 'Monument', category: 'monuments', image: '' }, facts: PACKET.facts, sources: [] },
      facts_hash: 'h',
      template: [],
      prompt: { version: 'narrator_v1', system: 's', max_tokens: 350 },
    } as unknown as PlanReply;
    const { user } = chapterPrompt(plan, 0);
    const body = JSON.parse(user);
    expect(body.target_sentences).toBe(3);
    expect(body.facts.map((f: { id: string }) => f.id)).toEqual(['f2']);
    expect(body.entities).toContainEqual({ ref: 'hg-person-2', name: 'Bhupatindra Malla' });
  });
});
