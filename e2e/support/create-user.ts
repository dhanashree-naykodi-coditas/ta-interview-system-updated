import { randomBytes } from 'node:crypto';
import { createContainer } from '../../apps/api/src/composition.js';

// Run by the end-to-end specs through tsx: makes one throw-away TA account in the development
// database and prints its name and one-time password as a single JSON line. The specs then do the
// first sign-in and the password change through the real screens.
const container = createContainer({
  NODE_ENV: 'development',
  DATABASE_URL:
    process.env.DATABASE_URL ?? 'postgres://ta_app:ta_dev_app@127.0.0.1:55432/ta_interview',
  APP_ORIGIN: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3200',
  LOG_LEVEL: 'fatal',
});
try {
  const username = `e2e.${randomBytes(4).toString('hex')}`;
  const created = await container.auth.createUser(
    { username, displayName: 'E2E Tester' },
    { type: 'operator', id: 'e2e', label: 'End-to-end test' },
  );
  process.stdout.write(
    `${JSON.stringify({ username, password: created.oneTimePassword, userId: created.id })}\n`,
  );
} finally {
  await container.shutdown();
}
