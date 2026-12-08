import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';

function lookup(ns: string, key: string): string {
  const value = `${ns}.${key}`
    .split('.')
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
  if (typeof value !== 'string') throw new Error(`missing message ${ns}.${key}`);
  return value;
}

// The page is a server component: give it a translator that reads en.json and
// strips rich-text tags, which is enough to check what the section says.
vi.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      lookup(ns, key).replace(/\{(\w+)\}/g, (_, k) => String(values?.[k] ?? `{${k}}`));
    t.rich = (key: string) => lookup(ns, key).replace(/<\/?\w+>/g, '');
    return t;
  },
}));

import MethodsPage from '../page';

async function render() {
  return renderToStaticMarkup(await MethodsPage());
}

describe('methods page: AI assistant section', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is absent while no MCP server is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', '');
    const html = await render();
    expect(html).not.toContain('id="ai-assistant"');
    expect(html).not.toContain(en.methods.assistant.heading);
  });

  it('gives the endpoint and the command to add it once configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', 'https://mcp.heritagegraph.xyz/mcp');
    const html = await render();
    expect(html).toContain('id="ai-assistant"');
    expect(html).toContain(en.methods.assistant.heading);
    expect(html).toContain('claude mcp add --transport http heritagegraph https://mcp.heritagegraph.xyz/mcp');
    expect(html).toContain('20 of 25 held-out questions');
  });
});
