// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import {
  installFakeApi,
  json,
  noContent,
  problem,
  sessionView,
} from '../../test/support/fake-api.js';

// TC-NOT-03, 13 (T-NOT-09): turning alerts on for this browser, the test button, and the
// missed-alert list. Real push delivery is a manual staging test (TC-NOT-06, 07).

const PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

const subscriptionJson = {
  endpoint: 'https://push.example.test/abc',
  keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) },
};

function stubBrowser(options: { permission?: NotificationPermission; subscribed?: boolean } = {}) {
  const subscription = { endpoint: subscriptionJson.endpoint, toJSON: () => subscriptionJson };
  let current: typeof subscription | null = options.subscribed ? subscription : null;
  const registration = {
    pushManager: {
      getSubscription: vi.fn(async () => current),
      subscribe: vi.fn(async () => {
        current = subscription;
        return subscription;
      }),
    },
  };
  const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
  vi.stubGlobal('Notification', { permission: options.permission ?? 'default', requestPermission });
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn(async () => registration),
      ready: Promise.resolve(registration),
      getRegistration: vi.fn(async () => registration),
    },
  });
  return { registration, requestPermission };
}

const openAlert = {
  id: 'a-1',
  interviewId: 'i-1',
  visitId: 'v-1',
  state: 'no_subscribers',
  recipientMode: 'all',
  effectiveEnd: '2027-03-10T05:15:00.000Z',
  createdAt: '2027-03-10T05:15:10.000Z',
  deliveries: { sent: 0, failed: 0, pending: 0 },
};

function api(extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {}) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/push/public-key': () => json(200, { publicKey: PUBLIC_KEY }),
    'GET /api/v1/push/subscriptions/mine': () => json(200, []),
    'GET /api/v1/alerts': () => json(200, []),
    ...extra,
  });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('turning alerts on', () => {
  it('says so when this browser cannot receive push alerts', async () => {
    api();
    renderApp('/notifications');
    expect(await screen.findByText(/does not support push alerts/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /enable alerts/i })).toBeNull();
  });

  it('asks permission on the click, subscribes, and sends the subscription to the server', async () => {
    const { requestPermission, registration } = stubBrowser();
    const posted: unknown[] = [];
    api({
      'POST /api/v1/push/subscriptions': (request) => {
        posted.push(request.body);
        return json(201, {
          id: 's-1',
          label: 'Chrome on Windows',
          status: 'active',
          createdAt: '2027-03-10T05:00:00.000Z',
          lastSuccessAt: null,
          lastFailureAt: null,
        });
      },
    });
    const { container } = renderApp('/notifications');
    const button = await screen.findByRole('button', { name: /enable alerts on this browser/i });
    expect(requestPermission).not.toHaveBeenCalled(); // never before a click
    await userEvent.click(button);
    await waitFor(() => expect(posted).toEqual([subscriptionJson]));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(registration.pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    await expectNoAxeViolations(container);
  });

  it('explains how to unblock alerts when the browser has them blocked', async () => {
    stubBrowser({ permission: 'denied' });
    api();
    renderApp('/notifications');
    expect(await screen.findByText(/blocked in this browser/i)).toBeTruthy();
  });

  it('says alerts are not set up when the server has no push keys', async () => {
    stubBrowser();
    api({ 'GET /api/v1/push/public-key': () => json(200, { publicKey: null }) });
    renderApp('/notifications');
    expect(await screen.findByText(/not set up on this server/i)).toBeTruthy();
  });

  it('states the limit in plain words', async () => {
    stubBrowser();
    api();
    renderApp('/notifications');
    expect(await screen.findByText(/only while this browser is running/i)).toBeTruthy();
  });
});

describe('browsers and the test button', () => {
  it('lists this person’s browsers and shows the result of a test', async () => {
    stubBrowser({ subscribed: true });
    api({
      'GET /api/v1/push/subscriptions/mine': () =>
        json(200, [
          {
            id: 's-1',
            label: 'Chrome on Windows',
            status: 'active',
            createdAt: '2027-03-10T05:00:00.000Z',
            lastSuccessAt: null,
            lastFailureAt: null,
          },
        ]),
      'POST /api/v1/push/test': () =>
        json(200, {
          results: [{ subscriptionId: 's-1', label: 'Chrome on Windows', outcome: 'sent' }],
        }),
    });
    renderApp('/notifications');
    const list = await screen.findByRole('list', { name: /your browsers/i });
    expect(within(list).getByText(/Chrome on Windows/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /send a test/i }));
    expect(await screen.findByText(/sent to Chrome on Windows/i)).toBeTruthy();
  });

  it('shows a clear message when the test is rate limited', async () => {
    stubBrowser({ subscribed: true });
    api({
      'GET /api/v1/push/subscriptions/mine': () =>
        json(200, [
          {
            id: 's-1',
            label: 'Chrome on Windows',
            status: 'active',
            createdAt: '2027-03-10T05:00:00.000Z',
            lastSuccessAt: null,
            lastFailureAt: null,
          },
        ]),
      'POST /api/v1/push/test': () =>
        problem(429, 'rate_limited', 'Wait a minute before sending another test.'),
    });
    renderApp('/notifications');
    await userEvent.click(await screen.findByRole('button', { name: /send a test/i }));
    expect(await screen.findByText(/wait a minute/i)).toBeTruthy();
  });
});

describe('the open alerts list', () => {
  it('lists alerts nobody acknowledged and lets a person acknowledge one', async () => {
    stubBrowser();
    let acknowledged = false;
    api({
      'GET /api/v1/alerts': () => json(200, acknowledged ? [] : [openAlert]),
      'POST /api/v1/alerts/a-1/acknowledge': () => {
        acknowledged = true;
        return noContent();
      },
    });
    const { container } = renderApp('/notifications');
    const list = await screen.findByRole('list', { name: /open alerts/i });
    expect(within(list).getByText(/no one could be reached/i)).toBeTruthy();
    expect(
      within(list)
        .getByRole('link', { name: /view interview/i })
        .getAttribute('href'),
    ).toBe('/interviews/i-1');
    await expectNoAxeViolations(container);
    await userEvent.click(within(list).getByRole('button', { name: /acknowledge/i }));
    await waitFor(() => expect(screen.queryByRole('list', { name: /open alerts/i })).toBeNull());
    expect(screen.getByText(/no open alerts/i)).toBeTruthy();
  });
});
