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
    pool: 'forks',
  },
});
