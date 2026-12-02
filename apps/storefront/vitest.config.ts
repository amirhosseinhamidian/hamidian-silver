import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@hamidian/guide-markdown': fileURLToPath(
        new URL('../../packages/guide-markdown/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Serialize jsdom test files to reduce load on Vitest's task-update RPC.
    fileParallelism: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
