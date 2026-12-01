import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The public bar is taller than the workspace bar, so pages under (site) must
 * take their header offset from the shared `--site-header-h` variable rather
 * than assuming the workspace bar's 3.5rem / top-14.
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(tsx?|css)$/.test(name) ? [full] : [];
  });
}

describe('(site) header offsets', () => {
  const root = join(process.cwd(), 'src', 'app', '(site)');

  it('hard-codes no workspace header height', () => {
    const offenders = sourceFiles(root).filter((f) =>
      /\b3\.5rem\b|\btop-14\b/.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')),
    );
    expect(offenders).toEqual([]);
  });
});
