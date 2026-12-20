import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import messages from '../../../../messages/en.json';
import { NarratorSheetBody } from '../narrator-sheet';
import { DEFAULTS, type NarratorSettings } from '@/lib/stories/settings';

function render(settings: NarratorSettings) {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages } as never,
      createElement(NarratorSheetBody, { open: true, onDone: () => undefined, settings, onChange: () => undefined, voices: [] }),
    ),
  );
}

const listening = messages.storyMode.setup.listening;

describe('narrator setup sheet', () => {
  it('shows step 1 (listening) first to every visitor, in house mode', () => {
    const html = render({ ...DEFAULTS, mode: 'house' });
    expect(html).toContain(listening);
    expect(html.indexOf(listening)).toBeLessThan(html.indexOf(messages.storyMode.setup.narrator));
  });

  it('never asks for a key for the house or plain narrator, which is what library plays use', () => {
    for (const mode of ['house', 'template'] as const) {
      const html = render({ ...DEFAULTS, mode });
      expect(html).not.toContain('type="password"');
      expect(html).not.toContain(messages.storyMode.setup.keyNote);
    }
  });

  it('asks for a key, and says where it goes, only inside "your own model"', () => {
    const html = render({ ...DEFAULTS, mode: 'own' });
    expect(html).toContain('type="password"');
    expect(html).toContain(messages.storyMode.setup.keyNote);
    expect(html).toContain(messages.storyMode.setup.remember);
  });

  it('offers the spending ceiling only with a visitor key', () => {
    expect(render({ ...DEFAULTS, mode: 'house' })).not.toContain(messages.storyMode.setup.ceiling);
    expect(render({ ...DEFAULTS, mode: 'own' })).toContain(messages.storyMode.setup.ceiling);
  });
});
