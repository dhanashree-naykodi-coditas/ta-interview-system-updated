// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import {
  installFakeApi,
  json,
  noContent,
  problem,
  sessionView,
} from '../../test/support/fake-api.js';

// FR-AUTH-06, TC-AUTH-12 (screen half), WCAG 2.1 AA: the forced and the voluntary password change.

afterEach(() => vi.unstubAllGlobals());

/** The text a screen reader would read for an element's aria-describedby (it may list several ids). */
const described = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

async function open(forced: boolean, extra: Record<string, () => Response> = {}) {
  let changed = false;
  const api = installFakeApi({
    'GET /api/v1/auth/session': () =>
      json(200, sessionView({ mustChangePassword: forced && !changed })),
    'POST /api/v1/auth/change-password': () => {
      changed = true;
      return noContent();
    },
    'GET /api/v1/dashboard/day': () => json(200, {}),
    ...extra,
  });
  const view = renderApp('/change-password');
  await screen.findByRole('heading', { level: 1, name: 'Choose a new password' });
  return { api, ...view };
}

const fill = async (current: string, next: string, confirm = next) => {
  await userEvent.type(screen.getByLabelText('Current password'), current);
  await userEvent.type(screen.getByLabelText('New password'), next);
  await userEvent.type(screen.getByLabelText('Confirm new password'), confirm);
};

describe('the change-password form', () => {
  it('explains a one-time password, states the rules, offers no way around and has no axe violations', async () => {
    const { container } = await open(true);
    expect(screen.getByText(/one-time password/i)).toBeTruthy();
    const rules = screen.getByText(/at least 12 characters/i);
    expect(screen.getByLabelText('New password').getAttribute('aria-describedby')).toContain(
      rules.id,
    );
    expect(screen.queryByRole('link', { name: 'Dashboard' })).toBeNull(); // no navigation until changed
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('uses the autocomplete values a password manager needs', async () => {
    await open(false);
    expect((screen.getByLabelText('Current password') as HTMLInputElement).autocomplete).toBe(
      'current-password',
    );
    expect((screen.getByLabelText('New password') as HTMLInputElement).autocomplete).toBe(
      'new-password',
    );
    expect((screen.getByLabelText('Confirm new password') as HTMLInputElement).autocomplete).toBe(
      'new-password',
    );
  });

  it('changes the password and goes to the dashboard', async () => {
    const { api } = await open(true);
    await fill('the one-time one', 'my own new passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(api.callsTo('POST /api/v1/auth/change-password')[0]?.body).toEqual({
      currentPassword: 'the one-time one',
      newPassword: 'my own new passphrase',
    });
  });

  it('does not send anything when the two new passwords differ, and says so on the field', async () => {
    const { api } = await open(false);
    await fill('current one here', 'my own new passphrase', 'a different passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    const confirm = screen.getByLabelText('Confirm new password');
    expect(confirm.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(confirm.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('The two passwords do not match.');
    expect(document.activeElement).toBe(confirm);
    expect(api.callsTo('POST /api/v1/auth/change-password')).toHaveLength(0);
  });

  it('shows each server reason against the right field and keeps what was typed', async () => {
    await open(false, {
      'POST /api/v1/auth/change-password': () =>
        problem(422, 'validation_failed', 'The new password is not acceptable.', {
          fieldErrors: [
            {
              field: 'currentPassword',
              code: 'incorrect',
              message: 'The current password is not correct.',
            },
            {
              field: 'newPassword',
              code: 'too_common',
              message: 'Choose a password that is harder to guess.',
            },
          ],
        }),
    });
    await fill('current one here', 'password1234!!');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    const current = screen.getByLabelText('Current password');
    const next = screen.getByLabelText('New password');
    expect(current.getAttribute('aria-invalid')).toBe('true');
    expect(next.getAttribute('aria-invalid')).toBe('true');
    expect(described(current)).toContain('The current password is not correct.');
    expect(described(next)).toContain('harder to guess');
    expect(document.activeElement).toBe(current); // the first field with a problem
    expect((current as HTMLInputElement).value).toBe('current one here');
    expect((next as HTMLInputElement).value).toBe('password1234!!');
  });

  it('is not reachable by someone who has to change the password before anything else', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView({ mustChangePassword: true })),
    });
    renderApp('/audit');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeTruthy();
  });
});
