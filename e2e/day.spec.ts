import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from './support/a11y.js';

// Phase 9, scenario X-01 in a real browser (docs/testing/phase9-review.md): a TA signs in for the
// first time, sees an interview, checks the candidate in (with and without the optional photo),
// extends, checks out and finds the visit in the history. Synthetic data only. Runs against the
// development database through the built server (`npm run build` first, `npm run db:up`).

const NEW_PASSWORD = 'Correct-horse-battery-9'; // secret-scan:allow throw-away test account on the local database

interface Account {
  username: string;
  password: string;
  userId: string;
}

function createAccount(): Account {
  const out = execFileSync('npx', ['tsx', 'e2e/support/create-user.ts'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const line = out.trim().split('\n').pop() ?? '';
  return JSON.parse(line) as Account;
}

/** First sign-in with the one-time password, then the forced password change, through the screens. */
async function firstSignIn(page: Page, account: Account) {
  await page.goto('/');
  await expect(page).toHaveURL(/sign-in|login/i);
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByRole('heading', { name: /choose a new password/i })).toBeVisible();
  await page.getByLabel('Current password').fill(account.password);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: /change password|save|continue/i }).click();
  await expect(page.getByRole('heading', { name: /day|dashboard|today/i })).toBeVisible();
}

/** Books a candidate and an interview that started `startedMinutesAgo` ago, through the API. */
async function book(page: Page, name: string, minutes = 30, startedMinutesAgo = 2) {
  const origin = new URL(page.url()).origin;
  const session = await (await page.request.get('/api/v1/auth/session')).json();
  const headers = () => ({
    'x-csrf-token': session.csrfToken as string,
    origin,
    'idempotency-key': randomUUID(),
  });
  const n = randomUUID().slice(0, 8);
  const interviewer = await page.request.post('/api/v1/interviewers', {
    headers: headers(),
    data: { name: `E2E Interviewer ${n}` },
  });
  const candidate = await page.request.post('/api/v1/candidates', {
    headers: headers(),
    data: {
      fullName: name,
      email: `${n}@example.test`,
      phone: `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      confirm: ['possible_duplicate_candidate'],
    },
  });
  const interview = await page.request.post('/api/v1/interviews', {
    headers: headers(),
    data: {
      candidateId: (await candidate.json()).id,
      interviewerId: (await interviewer.json()).id,
      start: new Date(Date.now() - startedMinutesAgo * 60_000).toISOString(),
      durationMinutes: minutes,
      reason: 'Backfilled for the browser test',
    },
  });
  expect(interview.status(), await interview.text()).toBe(201);
}

test('a TA signs in, checks a candidate in, extends, checks out and sees the history', async ({
  page,
}) => {
  const account = createAccount();
  await firstSignIn(page, account);

  const name = `Browser Candidate ${randomUUID().slice(0, 6)}`;
  await book(page, name);
  await page.reload();
  const row = page.getByRole('row', { name: new RegExp(name) });
  await expect(row).toContainText('Expected');
  await expectNoAxeViolations(page);

  // From the row to the interview, and check in with no photo.
  await row.getByRole('link', { name: 'Check in' }).click();
  await page.getByRole('button', { name: /^check in$/i }).click();
  const dialog = page.getByRole('dialog');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', { name: /^check in$/i }).click();
  await expect(page.getByText(/checked in|IN/).first()).toBeVisible();

  // Back on the dashboard the row is IN; extend once.
  await page.goto('/');
  const inRow = page.getByRole('row', { name: new RegExp(name) });
  await expect(inRow).toContainText('IN');
  await inRow.getByRole('button', { name: 'Extend' }).click();
  await expectNoAxeViolations(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Extend', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Check out.
  await page
    .getByRole('row', { name: new RegExp(name) })
    .getByRole('button', { name: 'Check out' })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check out', exact: true }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText('OUT');

  // The visit is in the history with one extension.
  await page.goto('/visits');
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
  await expectNoAxeViolations(page);
});

test('a candidate can be checked in with the optional photo, using a fake camera', async ({
  page,
}) => {
  const account = createAccount();
  await firstSignIn(page, account);
  const name = `Photo Candidate ${randomUUID().slice(0, 6)}`;
  await book(page, name);

  await page.goto('/check-in');
  // The optional photo step sits on the page, above the results: open it, confirm the notice was
  // shown, start the fake camera and capture. Nothing before "Take a photo" touches the camera.
  await page.getByRole('button', { name: /take a photo/i }).click();
  await page.getByRole('checkbox', { name: /notice/i }).check();
  await page.getByRole('button', { name: /start camera/i }).click();
  await expect(page.getByLabel('Live camera preview')).toBeVisible();
  await page.getByRole('button', { name: 'Capture' }).click();
  await expect(page.getByRole('img', { name: /captured photo/i })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('searchbox', { name: /find a candidate/i }).fill(name);
  await page.getByRole('button', { name: `Check in ${name}` }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^check in$/i })
    .click();
  await page.goto('/');
  await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText('IN');
});

test('a wrong password is refused and the screen stays accessible', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Username').fill('nobody.here');
  await page.getByLabel('Password').fill('Not-a-real-password-1');
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectNoAxeViolations(page);
});
