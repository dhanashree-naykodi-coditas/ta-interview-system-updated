import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (docs/testing-strategy.md section 1). `*.api.spec.ts` files use only HTTP and need
 * no browser; every other `*.spec.ts` runs in the browser matrix. The browsers are installed on
 * demand with `npx playwright install`; that download is a deliberate step, not part of `npm install`.
 *
 * By default Playwright starts the built server (run `npm run build` first) on port 3200 against the
 * development database from `npm run db:up`. Set E2E_BASE_URL to test an already running instance
 * such as staging.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3200';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure', permissions: [], serviceWorkers: 'allow' },
  projects: [
    { name: 'api', testMatch: /.*\.api\.spec\.ts/ },
    { name: 'chromium', testIgnore: /.*\.api\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testIgnore: /.*\.api\.spec\.ts/, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testIgnore: /.*\.api\.spec\.ts/, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'node apps/api/dist/server.js',
        url: `${baseURL}/healthz`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: {
          NODE_ENV: 'development',
          PORT: '3200',
          APP_ORIGIN: baseURL,
          LOG_LEVEL: 'warn',
          DATABASE_URL:
            process.env.DATABASE_URL ?? 'postgres://ta_app:ta_dev_app@127.0.0.1:55432/ta_interview',
        },
      },
});
