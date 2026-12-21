import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    testTimeout: 60000,
    coverage: {
      provider: 'v8',
      // Свой каталог на каждый прогон: два одновременных прогона не стирают друг другу coverage/.tmp.
      reportsDirectory: join(tmpdir(), 'storm-coverage-' + process.pid),
      include: ['packages/engine/src/**/*.ts'],
      exclude: ['packages/engine/src/types.ts'],
      reporter: ['text-summary', 'text'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
