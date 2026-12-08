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
    vi.stubEnv('NEXT_PUBLIC_MCP_URL', ' https://mcp.heritagegraph.xyz/mcp ');
    expect(mcpEndpoint()).toBe('https://mcp.heritagegraph.xyz/mcp');
  });
});
