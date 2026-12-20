import path from 'node:path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  esbuild: { jsx: 'automatic' },
  // Newer Vite (used by Vitest 4) reads `oxc`; older type definitions do not know it.
  ...({ oxc: { jsx: { runtime: 'automatic' } } } as object),
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
