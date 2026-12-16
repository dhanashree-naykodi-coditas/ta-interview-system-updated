// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../test/support/render-app.js';
import { installFakeApi, json, noContent, problem, sessionView } from '../test/support/fake-api.js';

// docs/ui-design.md sections 4, 9 and F11, TC-AUTH-19, TC-AUTH-20: the frame around every page,
// the sign-in dialog over an expired session, and the idle warning.

afterEach(() => vi.unstubAllGlobals());

const settings = () => json(200, { officeTimeZone: 'Asia/Kolkata' });
const emptyAudit = () => json(200, { items: [], nextCursor: null });

const emptyDay = {
  date: '2027-09-01',
  serverNow: '2027-09-01T05:00:00.000Z',
  zone: 'Asia/Kolkata',
  summary: { expected: 0, in: 0, out: 0, overrun: 0, cancelled: 0, rescheduled: 0 },
  rows: [],
  truncated: false,
  banners: { openAlerts: [], myPushActive: true },
};

describe('the frame', () => {
  it('has a skip link, landmarks, the signed-in name, navigation that marks the current page, and no axe violations', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/settings/public': settings,
      'GET /api/v1/audit': emptyAudit,
    });
    const { container } = renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip.getAttribute('href')).toBe('#main');
    expect(document.getElementById('main')?.tagName).toBe('MAIN');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Audit log' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      within(nav).getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current'),
    ).toBeNull();
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('signs out from the button and shows the sign-in screen', async () => {
    const api = installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/dashboard/day': () => json(200, emptyDay),
      'POST /api/v1/auth/logout': () => noContent(),
    });
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(api.callsTo('POST /api/v1/auth/logout')[0]?.headers.get('x-csrf-token')).toBe('csrf-1');
  });

  it('sends a signed-in person away from the sign-in page, and shows a plain message for an unknown address', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/dashboard/day': () => json(200, emptyDay),
    });
    const { unmount } = renderApp('/sign-in');
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    unmount();
    renderApp('/no/such/page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });
});

describe('a session that ends while a page is open (EC-SEC-01, F11)', () => {
  async function expire() {
    let expired = false;
    const api = installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/settings/public': settings,
      'GET /api/v1/audit': () =>
        expired
          ? problem(401, 'unauthenticated', 'Sign in to continue.')
          : json(200, { items: [], nextCursor: null }),
      'POST /api/v1/auth/login': () => json(200, sessionView({ csrfToken: 'csrf-2' })),
    });
    const view = renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    await userEvent.type(screen.getByLabelText('Target ID'), 'half-typed-id');
    expired = true;
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    return { api, dialog, ...view, setExpired: (v: boolean) => (expired = v) };
  }

  it('opens a sign-in dialog over the page, focused on the password, with the page and its input intact', async () => {
    const { dialog, container } = await expire();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByText(/your session has ended/i)).toBeTruthy();
    expect((within(dialog).getByLabelText('Username') as HTMLInputElement).value).toBe('asha.rao');
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Password'));
    expect((screen.getByLabelText('Target ID') as HTMLInputElement).value).toBe('half-typed-id');
    await expectNoAxeViolations(container);
  });

  it('still focuses the password under StrictMode, which runs effects twice in development', async () => {
    // The dialog opens while a button on the page has focus, as in real use: closing and reopening
    // the dialog's effects must not send focus back to that button, or to the username field.
    let expired = false;
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/settings/public': settings,
      'GET /api/v1/audit': () =>
        expired ? problem(401, 'unauthenticated', 'Sign in to continue.') : emptyAudit(),
    });
    renderApp('/audit', { strict: true });
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    expired = true;
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByLabelText('Password')),
    );
  });

  it('cannot be dismissed with Escape, and keeps Tab inside the dialog', async () => {
    const { dialog } = await expire();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Sign in again' })).toBe(dialog);
    const controls = within(dialog)
      .getAllByRole('textbox')
      .concat(within(dialog).getAllByLabelText('Password'), within(dialog).getAllByRole('button'));
    expect(controls.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 8; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes after signing in, leaves the typed text where it was, and lets the user retry with one click', async () => {
    const { api, setExpired } = await expire();
    setExpired(false);
    await userEvent.type(
      screen.getByLabelText('Password', { selector: '[role="dialog"] input' }),
      'a long enough passphrase',
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }),
    );
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByLabelText('Target ID') as HTMLInputElement).value).toBe('half-typed-id');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(api.callsTo('GET /api/v1/audit').at(-1)?.query.get('targetId')).toBe('half-typed-id');
    expect(api.callsTo('POST /api/v1/auth/login')).toHaveLength(1);
  });

  it('keeps the dialog and shows the reason when the new sign-in fails', async () => {
    const { api } = await expire();
    api.set('POST /api/v1/auth/login', () =>
      problem(401, 'invalid_credentials', 'The username or password is not correct.'),
    );
    await userEvent.type(
      screen.getByLabelText('Password', { selector: '[role="dialog"] input' }),
      'wrong passphrase!!',
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }),
    );
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toContain(
      'not correct',
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('idle warning (TC-AUTH-20, WCAG 2.2.1)', () => {
  const soon = () => {
    const now = Date.now();
    return sessionView({
      serverTime: new Date(now).toISOString(),
      idleExpiresAt: new Date(now + 100_000).toISOString(),
    });
  };

  it('offers to stay signed in when under two minutes remain, and Stay signed in asks the server as a user request', async () => {
    let extended = false;
    const api = installFakeApi({
      'GET /api/v1/auth/session': (req) => {
        if (
          req.headers.get('x-background-poll') !== '1' &&
          api.callsTo('GET /api/v1/auth/session').length > 1
        )
          extended = true;
        return json(200, extended ? sessionView() : soon());
      },
      'GET /api/v1/dashboard/day': () => json(200, emptyDay),
    });
    const { container } = renderApp('/');
    const dialog = await screen.findByRole('dialog', { name: 'You are about to be signed out' });
    expect(dialog.textContent).toMatch(/inactive/i);
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: 'Stay signed in' }),
      ),
    );
    await expectNoAxeViolations(container);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay signed in' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const last = api.callsTo('GET /api/v1/auth/session').at(-1);
    expect(last?.headers.has('x-background-poll')).toBe(false);
  });

  it('treats Escape as "Stay signed in", the safe choice', async () => {
    let calls = 0;
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, ++calls === 1 ? soon() : sessionView()),
      'GET /api/v1/dashboard/day': () => json(200, emptyDay),
    });
    renderApp('/');
    await screen.findByRole('dialog', { name: 'You are about to be signed out' });
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it('can sign out from the warning', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, soon()),
      'GET /api/v1/dashboard/day': () => json(200, emptyDay),
      'POST /api/v1/auth/logout': () => noContent(),
    });
    renderApp('/');
    const dialog = await screen.findByRole('dialog', { name: 'You are about to be signed out' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out now' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
  });
});
