// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import {
  installFakeApi,
  json,
  noContent,
  problem,
  sessionView,
} from '../../test/support/fake-api.js';

// TC-DASH-02, 04, 07, 09, 10, 16 (T-DASH-02, 03, 04, 07): the day view.

const row = (over: Record<string, unknown> = {}) => ({
  interviewId: 'i-1',
  candidate: { id: 'c-1', name: 'Meera Nair', email: 'meera@example.test', phone: '+919876500001' },
  interviewer: { id: 'v-1', name: 'Dev Patel' },
  start: '2027-09-01T04:30:00.000Z', // 10:00 IST
  scheduledEnd: '2027-09-01T05:15:00.000Z',
  effectiveEnd: '2027-09-01T05:15:00.000Z',
  durationMinutes: 45,
  status: 'Expected',
  visit: null,
  extensionsUsed: 0,
  extensionsRemaining: 2,
  flags: { overrun: false, minutesOver: 0, late: false, noCheckIn: false },
  alert: null,
  actions: { checkIn: true, extend: false, checkOut: false, cancel: true },
  ...over,
});

const day = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  date: '2027-09-01',
  serverNow: '2027-09-01T05:20:00.000Z',
  zone: 'Asia/Kolkata',
  summary: { expected: 1, in: 1, out: 0, overrun: 1, cancelled: 0, rescheduled: 0 },
  rows,
  truncated: false,
  banners: { openAlerts: [], myPushActive: true },
  ...over,
});

const overrunRow = row({
  interviewId: 'i-2',
  candidate: { id: 'c-2', name: 'Asha Rao', email: 'asha@example.test', phone: '+919876500002' },
  status: 'IN',
  visit: {
    id: 'vis-2',
    checkedInAt: '2027-09-01T04:32:00.000Z',
    checkedOutAt: null,
  },
  flags: { overrun: true, minutesOver: 5, late: false, noCheckIn: false },
  actions: { checkIn: false, extend: true, checkOut: true, cancel: false },
});

function api(
  body: unknown = day([row(), overrunRow]),
  extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {},
) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () =>
      json(200, { officeTimeZone: 'Asia/Kolkata', dashboardPollSeconds: 600 }),
    'GET /api/v1/interviewers': () =>
      json(200, {
        items: [{ id: 'v-1', name: 'Dev Patel', email: null, active: true, version: 1 }],
      }),
    'GET /api/v1/dashboard/day': () => json(200, body),
    ...extra,
  });
}

describe('the day table', () => {
  it('shows name, email, phone, interviewer, date, time, duration and status', async () => {
    api();
    const { container } = renderApp('/');
    const table = await screen.findByRole('table', { name: /interviews for/i });
    const meera = within(table).getByRole('row', { name: /meera nair/i });
    expect(within(meera).getByText('meera@example.test')).toBeTruthy();
    expect(within(meera).getByText('+919876500001')).toBeTruthy();
    expect(within(meera).getByText('Dev Patel')).toBeTruthy();
    expect(within(meera).getByText(/10:00/)).toBeTruthy();
    expect(within(meera).getByText(/45 min/)).toBeTruthy();
    expect(within(meera).getByText('Expected')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('labels every cell with its column for the phone card layout', async () => {
    api();
    renderApp('/');
    const table = await screen.findByRole('table', { name: /interviews for/i });
    const cells = within(table).getAllByRole('cell');
    expect(cells.every((c) => c.getAttribute('data-label'))).toBe(true);
  });

  it('says when the day is empty', async () => {
    api(
      day([], {
        summary: { expected: 0, in: 0, out: 0, overrun: 0, cancelled: 0, rescheduled: 0 },
      }),
    );
    renderApp('/');
    expect(await screen.findByText(/no interviews/i)).toBeTruthy();
  });
});

describe('overrun highlight (TC-DASH-07)', () => {
  it('marks an overrun row in words, not colour alone, with the minutes over', async () => {
    api();
    renderApp('/');
    const table = await screen.findByRole('table', { name: /interviews for/i });
    const asha = within(table).getByRole('row', { name: /asha rao/i });
    expect(within(asha).getByText(/5 min over/i)).toBeTruthy();
    expect(asha.className).toMatch(/overrun/);
    const meera = within(table).getByRole('row', { name: /meera nair/i });
    expect(within(meera).queryByText(/min over/i)).toBeNull();
  });
});

describe('filters and summary (TC-DASH-04)', () => {
  it('sends the interviewer filter and the status chosen from a summary count', async () => {
    const fake = api();
    renderApp('/');
    await screen.findByRole('table', { name: /interviews for/i });
    await userEvent.selectOptions(screen.getByLabelText(/interviewer/i), 'v-1');
    await userEvent.click(screen.getByRole('button', { name: /^in\b.*1/i }));
    const last = fake.calls.filter((c) => c.path === '/api/v1/dashboard/day').at(-1)!;
    expect(last.query.get('interviewerId')).toBe('v-1');
    expect(last.query.get('status')).toBe('in');
  });

  it('shows the counts', async () => {
    api();
    renderApp('/');
    const summary = await screen.findByRole('group', { name: /summary/i });
    expect(within(summary).getByRole('button', { name: /expected 1/i })).toBeTruthy();
    expect(within(summary).getByText(/overrun/i)).toBeTruthy();
  });
});

describe('alerts and actions (TC-DASH-16, 18)', () => {
  it('lists open alerts and acknowledges one', async () => {
    const fake = api(
      day([row(), overrunRow], {
        banners: {
          myPushActive: false,
          openAlerts: [
            {
              alertId: 'a-1',
              interviewId: 'i-2',
              candidateName: 'Asha Rao',
              interviewer: 'Dev Patel',
              minutesOver: 5,
              state: 'no_subscribers',
              recipientMode: 'all',
            },
          ],
        },
      }),
      { 'POST /api/v1/alerts/a-1/acknowledge': () => noContent() },
    );
    renderApp('/');
    const banner = await screen.findByRole('region', { name: /open alerts/i });
    expect(within(banner).getByText(/Asha Rao/)).toBeTruthy();
    expect(screen.getByText(/alerts are not turned on/i)).toBeTruthy();
    await userEvent.click(within(banner).getByRole('button', { name: /acknowledge/i }));
    expect(fake.calls.some((c) => c.path === '/api/v1/alerts/a-1/acknowledge')).toBe(true);
  });

  it('offers only the actions the server allows', async () => {
    api();
    renderApp('/');
    const table = await screen.findByRole('table', { name: /interviews for/i });
    const meera = within(table).getByRole('row', { name: /meera nair/i });
    expect(within(meera).getByRole('link', { name: /check in/i })).toBeTruthy();
    expect(within(meera).queryByRole('button', { name: /extend/i })).toBeNull();
    const asha = within(table).getByRole('row', { name: /asha rao/i });
    expect(within(asha).getByRole('button', { name: /extend/i })).toBeTruthy();
    expect(within(asha).getByRole('button', { name: /check out/i })).toBeTruthy();
    expect(within(asha).queryByRole('link', { name: /check in/i })).toBeNull();
  });
});

describe('failures (TC-DASH-13)', () => {
  it('keeps the data and says it is not updating when a refresh fails', async () => {
    let fail = false;
    api(undefined, {
      'GET /api/v1/dashboard/day': () =>
        fail ? problem(503, 'not_ready', 'Not ready.') : json(200, day([row()])),
    });
    renderApp('/');
    await screen.findByRole('table', { name: /interviews for/i });
    fail = true;
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }));
    expect(await screen.findByText(/not updating/i)).toBeTruthy();
    expect(screen.getByRole('row', { name: /meera nair/i })).toBeTruthy();
  });
});
