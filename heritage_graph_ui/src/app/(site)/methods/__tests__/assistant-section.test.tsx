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

/** Rich text the way next-intl renders it: each <tag>…</tag> through values[tag]. */
function rich(text: string, values: Record<string, unknown> = {}): React.ReactNode[] {
  return text.split(/(<(\w+)>.*?<\/\2>)/).flatMap((part, i) => {
    if (i % 3 === 2) return [];   // the captured tag name
    const m = /^<(\w+)>(.*)<\/\1>$/.exec(part);
    if (!m) return [part];
    const fn = values[m[1]] as ((c: React.ReactNode) => React.ReactNode) | undefined;
    return [fn ? fn(m[2]) : m[2]];
  }).filter((p) => p !== '');
}

// The page is a server component: give it a translator that reads en.json.
vi.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      lookup(ns, key).replace(/\{(\w+)\}/g, (_, k) => String(values?.[k] ?? `{${k}}`));
    t.rich = (key: string, values?: Record<string, unknown>) => rich(lookup(ns, key), values);
    return t;
  },
}));

// The connection tabs are a client component.
vi.mock('next-intl', () => ({
  useTranslations: (ns: string) => {
    const t = (key: string) => lookup(ns, key);
    t.rich = (key: string, values?: Record<string, unknown>) => rich(lookup(ns, key), values);
    return t;
  },
}));

import { mcpSnippets } from '@/components/methods/mcp-connect';
import { McpSection } from '@/components/methods/mcp-section';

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

  it('is placed on the page once configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', 'https://heritagegraph.cair-nepal.org/mcp');
    const page = await MethodsPage();
    const found = (node: unknown): boolean => {
      if (!node || typeof node !== 'object') return false;
      const el = node as { type?: unknown; props?: { url?: string; children?: unknown } };
      if (el.type === McpSection) return el.props?.url === 'https://heritagegraph.cair-nepal.org/mcp';
      const kids = el.props?.children;
      return Array.isArray(kids) ? kids.some(found) : found(kids);
    };
    expect(found(page)).toBe(true);
  });

  it('documents the server: details, connection, tools, limits, accuracy', async () => {
    const html = renderToStaticMarkup(await McpSection({ url: 'https://heritagegraph.cair-nepal.org/mcp' }));
    const a = en.methods.assistant;
    expect(html).toContain('id="ai-assistant"');
    for (const heading of [a.heading, a.server.heading, a.connect.heading, a.examples.heading,
      a.tools.heading, a.answers.heading, a.limits.heading, a.accuracy.heading]) {
      expect(html).toContain(heading.replace(/'/g, '&#x27;'));
    }
    expect(html).toContain('claude mcp add --transport http heritagegraph https://heritagegraph.cair-nepal.org/mcp');
    expect(html).toContain('mailto:info@cair-nepal.org');
    for (const tool of Object.keys(a.tools.list)) expect(html).toContain(tool);
    expect(html).toContain('20 of 25 questions');
  });

  it('builds a working config for each client', () => {
    const s = mcpSnippets('https://mcp.test/mcp');
    expect(JSON.parse(s.cursor).mcpServers.heritagegraph).toEqual({
      url: 'https://mcp.test/mcp',
      headers: { Authorization: 'Bearer YOUR_API_KEY' },
    });
    expect(JSON.parse(s.vscode).servers.heritagegraph.type).toBe('http');
    expect(JSON.parse(s.claudeDesktop).mcpServers.heritagegraph.args).toEqual([
      '-y', 'mcp-remote', 'https://mcp.test/mcp', '--header', 'Authorization: Bearer YOUR_API_KEY',
    ]);
    expect(s.claudeCode).toContain('--header "Authorization: Bearer YOUR_API_KEY"');
  });
});
