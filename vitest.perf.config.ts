import { defineConfig } from 'vitest/config';

// On-demand performance checks (`npm run test:perf`). Kept out of the normal run because they seed a
// full office day and take a minute; the normal suite stays fast for every commit.
export default defineConfig({
  test: {
    include: ['apps/api/test/perf/**/*.perf.ts'],
    globalSetup: ['apps/api/test/support/global-setup.ts'],
    testTimeout: 300_000,
    hookTimeout: 120_000,
    pool: 'threads',
  },
});
