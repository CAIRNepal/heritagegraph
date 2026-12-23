import { describe, expect, it } from 'vitest';

import type { Story, StoryRecord } from '@/lib/stories/build-story';
import { splitCitations, storyFacts, storySystemPrompt, storyUserPrompt } from '@/lib/stories/story-prompt';

const rec = (label: string, extra: Partial<StoryRecord> = {}): StoryRecord =>
  ({ id: label, segment: 's', pk: label, label, labelNe: null, typeLabel: 'Monument', comment: null, imageUrl: null, imageCredit: null, degree: 1, node: {} as StoryRecord['node'], ...extra }) as StoryRecord;

const story: Story = {
  focus: rec('Nyatapola Temple', { labelNe: 'न्यातपोल', comment: 'A five-storey pagoda.' }),
  stops: [
    {
      key: 'k',
      question: { en: 'Where does it stand?' },
      kind: 'place',
      direction: 'out',
      order: 1,
      links: [
        { record: rec('Bhaktapur', { typeLabel: 'Place' }), phrase: 'stands in', direction: 'out', provenance: { source: 'Wikidata', confidence: null, confidenceScore: null, assertedBy: null, temporalScope: null, assertedAt: null } },
      ],
    },
  ],
  sources: [rec('Gutschow 2011', { typeLabel: 'Source' })],
};

describe('story prompt', () => {
  it('numbers each fact once, with its source', () => {
    const facts = storyFacts(story);
    expect(facts.map((f) => f.id)).toEqual(['F1', 'F2', 'F3', 'F4']);
    expect(facts[2].text).toBe('Nyatapola Temple stands in Bhaktapur (place). [source: Wikidata]');
    expect(facts[3].text).toContain('cites Gutschow 2011');
  });

  it('puts the facts and a capped visitor wish in the user prompt', () => {
    const prompt = storyUserPrompt(story, storyFacts(story), 'x'.repeat(500));
    expect(prompt).toContain('[F1] Nyatapola Temple is a monument (in Nepali: न्यातपोल).');
    expect(prompt).toMatch(/Visitor request \(tone or focus only\): x{300}$/);
  });

  it('asks for Nepali when the page is in Nepali', () => {
    expect(storySystemPrompt('ne')).toContain('Nepali');
    expect(storySystemPrompt('en')).toContain('in English');
  });

  it('splits citation markers out of the text', () => {
    expect(splitCitations('It stands. [F1, F3] Old. [F2]')).toEqual([
      { text: 'It stands. ', cites: ['F1', 'F3'] },
      { text: ' Old. ', cites: ['F2'] },
    ]);
  });
});
