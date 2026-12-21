import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    testTimeout: 60000,
    coverage: {
      provider: 'v8',
      include: ['packages/engine/src/**/*.ts'],
      exclude: ['packages/engine/src/types.ts'],
      reporter: ['text-summary', 'text'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
