import { defineConfig } from 'vitest/config';

// One Vitest run for the whole repository. Database tests share one PostgreSQL server and clone a
// migrated template database per test file (apps/api/test/support/global-setup.ts).
export default defineConfig({
  test: {
    include: [
      'apps/*/src/**/*.test.{ts,tsx}',
      'apps/*/test/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
      'tools/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/api/test/fixtures/**'],
    globalSetup: ['apps/api/test/support/global-setup.ts'],
    setupFiles: ['apps/web/test/support/setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // Threads, not forks: on Windows a forked worker sometimes died as it started (exit code
    // 0xC0000409, in a different test file each time), about one run in three. Five full runs on
    // threads were clean. The cause is not understood (docs/modules/VIS/review.md, RV-M3-07).
    pool: 'threads',
  },
});
