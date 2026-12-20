import { afterEach, describe, expect, it, vi } from 'vitest';

import { mcpEndpoint } from '@/lib/provenance';

describe('mcpEndpoint', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is null when no MCP server is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', '');
    expect(mcpEndpoint()).toBeNull();
  });

  it('is the configured URL, trimmed', () => {
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', ' https://heritagegraph.cair-nepal.org/mcp ');
    expect(mcpEndpoint()).toBe('https://heritagegraph.cair-nepal.org/mcp');
  });
});
