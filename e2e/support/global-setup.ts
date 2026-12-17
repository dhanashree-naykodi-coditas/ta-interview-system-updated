import { execFileSync } from 'node:child_process';

/**
 * Brings the development database up to the current schema before the browser specs run, so a
 * database last migrated several milestones ago does not fail the dashboard. Skipped when the specs
 * point at an already running instance (E2E_BASE_URL), which owns its own database.
 */
export default function globalSetup(): void {
  if (process.env.E2E_BASE_URL) return;
  execFileSync('npx', ['tsx', 'apps/api/src/cli/migrate.ts'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      DATABASE_URL_MIGRATOR:
        process.env.DATABASE_URL_MIGRATOR ??
        'postgres://ta_migrator:ta_dev_migrator@127.0.0.1:55432/ta_interview',
    },
  });
}
