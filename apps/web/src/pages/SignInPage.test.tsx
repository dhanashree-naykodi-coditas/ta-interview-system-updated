// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-AUTH-19 groundwork (FR-AUTH-03, FR-AUTH-05, NFR-USE, WCAG 2.1 AA): the sign-in screen.

afterEach(() => vi.unstubAllGlobals());

const signedOut = () => problem(401, 'unauthenticated', 'Sign in to continue.');

async function open(extra: Record<string, () => Response> = {}) {
  const api = installFakeApi({
    'GET /api/v1/auth/session': signedOut,
    'GET /api/v1/settings/public': () => json(200, {}),
    ...extra,
  });
  const view = renderApp('/sign-in');
  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  return { api, ...view };
}

const fill = async (user = 'asha.rao', password = 'a long enough passphrase') => {
  await userEvent.type(screen.getByLabelText('Username'), user);
  await userEvent.type(screen.getByLabelText('Password'), password);
};

describe('the sign-in form', () => {
  it('has labelled fields, one h1 and no axe violations', async () => {
    const { container } = await open();
    expect((screen.getByLabelText('Username') as HTMLInputElement).autocomplete).toBe('username');
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(password.type).toBe('password');
    expect(password.autocomplete).toBe('current-password');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await expectNoAxeViolations(container);
  });

  it('signs in and goes to the dashboard', async () => {
    const { api } = await open({
      'POST /api/v1/auth/login': () => json(200, sessionView()),
      'GET /api/v1/dashboard/day': () => json(200, {}),
    });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(api.callsTo('POST /api/v1/auth/login')[0]?.body).toEqual({
      username: 'asha.rao',
      password: 'a long enough passphrase',
    });
  });

  it('goes to the change-password screen when the password is a one-time one', async () => {
    await open({
      'POST /api/v1/auth/login': () => json(200, sessionView({ mustChangePassword: true })),
    });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeTruthy();
  });

  it('says the same thing for any wrong credentials, keeps the username, clears the password and moves focus to the message', async () => {
    await open({
      'POST /api/v1/auth/login': () =>
        problem(401, 'invalid_credentials', 'The username or password is not correct.'),
    });
    await fill('asha.rao', 'wrong password!!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The username or password is not correct.');
    expect(document.activeElement).toBe(alert);
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('asha.rao');
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
  });

  it('shows the lock-out and rate-limit message with the wait, never a code', async () => {
    await open({
      'POST /api/v1/auth/login': () =>
        new Response(
          JSON.stringify({
            type: 't',
            title: 'T',
            status: 429,
            code: 'rate_limited',
            detail: 'Too many attempts.',
            requestId: 'req-9',
          }),
          { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '45' } },
        ),
    });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Too many attempts.');
    expect(alert.textContent).toContain('Try again in 45 seconds.');
    expect(alert.textContent).not.toContain('rate_limited');
  });

  it('says so when the network is down and keeps what was typed', async () => {
    const { api } = await open();
    api.set('POST /api/v1/auth/login', () => {
      throw new TypeError('Failed to fetch');
    });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/offline/i);
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('asha.rao');
  });

  it('does not send twice if the button is pressed twice while waiting', async () => {
    let release: (r: Response) => void = () => undefined;
    const { api } = await open({
      'POST /api/v1/auth/login': () =>
        new Promise<Response>((resolve) => (release = resolve)) as unknown as Response,
    });
    await fill();
    const button = screen.getByRole('button', { name: 'Sign in' });
    await userEvent.click(button);
    expect(
      (screen.getByRole('button', { name: /signing in/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await userEvent.keyboard('{Enter}');
    release(json(200, sessionView()));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(api.callsTo('POST /api/v1/auth/login')).toHaveLength(1);
  });

  it('refuses to submit an empty form and says which field is missing', async () => {
    const { api } = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const username = screen.getByLabelText('Username');
    expect(username.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(username.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Enter your username.');
    expect(document.activeElement).toBe(username);
    expect(api.callsTo('POST /api/v1/auth/login')).toHaveLength(0);
  });

  it('is shown instead of any protected page when nobody is signed in, and returns there after signing in', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': signedOut,
      'POST /api/v1/auth/login': () => json(200, sessionView()),
      'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
      'GET /api/v1/audit': () => json(200, { items: [], nextCursor: null }),
    });
    renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Audit log' })).toBeTruthy();
  });
});
