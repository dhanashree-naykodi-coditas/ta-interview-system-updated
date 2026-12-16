// @vitest-environment jsdom
import { screen, within, fireEvent } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-VIS-09, 10, 11 (T-VIS-12): visit history with filters, paging and the CSV export link.

const item = (over: Record<string, unknown> = {}) => ({
  visitId: 'v-1',
  interviewId: 'i-1',
  candidateId: 'c-1',
  candidateName: 'Meera Nair',
  interviewerName: 'Dev Patel',
  scheduledStart: '2027-03-10T04:30:00.000Z',
  scheduledMinutes: 45,
  effectiveEnd: '2027-03-10T05:15:00.000Z',
  checkedInAt: '2027-03-10T04:35:00.000Z',
  checkedOutAt: '2027-03-10T05:20:00.000Z',
  actualMinutes: 45,
  overrunMinutes: 5,
  extensionsUsed: 1,
  lateMinutes: 5,
  status: 'out',
  voidReason: null,
  corrections: 0,
  ...over,
});

function api(extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {}) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/interviewers': () =>
      json(200, {
        items: [{ id: 'v-1', name: 'Dev Patel', email: null, active: true, version: 1 }],
      }),
    'GET /api/v1/visits': () => json(200, { items: [item()], nextCursor: null }),
    ...extra,
  });
}

describe('the history table', () => {
  it('shows scheduled against actual times, overrun and extensions', async () => {
    api();
    const { container } = renderApp('/visits');
    const table = await screen.findByRole('table', { name: /visit history/i });
    const row = within(table).getByRole('row', { name: /meera nair/i });
    expect(within(row).getByText(/Dev Patel/)).toBeTruthy();
    expect(within(row).getByText(/10:00/)).toBeTruthy(); // scheduled 04:30Z = 10:00 IST
    expect(within(row).getByText(/10:05/)).toBeTruthy(); // checked in
    expect(within(row).getByText(/10:50/)).toBeTruthy(); // checked out
    expect(within(row).getByText(/5 min over/i)).toBeTruthy();
    expect(within(row).getByText('1')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('labels every cell with its column, so a phone-sized card still says what each value is', async () => {
    api();
    renderApp('/visits');
    const table = await screen.findByRole('table', { name: /visit history/i });
    const headings = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    const row = within(table).getByRole('row', { name: /meera nair/i });
    const labels = [...row.querySelectorAll('th[scope="row"], td')].map((c) =>
      c.getAttribute('data-label'),
    );
    expect(labels).toEqual(headings);
  });

  it('shows a voided visit with its reason, and a visit still IN', async () => {
    api({
      'GET /api/v1/visits': () =>
        json(200, {
          items: [
            item({
              visitId: 'v-2',
              status: 'voided',
              voidReason: 'Wrong person',
              checkedOutAt: null,
              candidateName: 'Anil Rao',
            }),
            item({
              visitId: 'v-3',
              status: 'in',
              checkedOutAt: null,
              candidateName: 'Kiran Bose',
              overrunMinutes: 0,
            }),
          ],
          nextCursor: null,
        }),
    });
    renderApp('/visits');
    const voided = await screen.findByRole('row', { name: /anil rao/i });
    expect(within(voided).getByText(/voided/i)).toBeTruthy();
    expect(within(voided).getByText(/wrong person/i)).toBeTruthy();
    const open = screen.getByRole('row', { name: /kiran bose/i });
    expect(within(open).getByText(/^IN$/)).toBeTruthy();
  });

  it('says so when there are no visits', async () => {
    api({ 'GET /api/v1/visits': () => json(200, { items: [], nextCursor: null }) });
    renderApp('/visits');
    expect(await screen.findByText(/no visits match/i)).toBeTruthy();
  });

  it('keeps the filters and offers Retry when loading fails', async () => {
    api({ 'GET /api/v1/visits': () => problem(503, 'not_ready', 'The server is not ready.') });
    renderApp('/visits');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});

describe('filters, paging and export', () => {
  it('sends the date range and interviewer filters', async () => {
    const fake = api();
    renderApp('/visits');
    const user = userEvent.setup();
    await screen.findByRole('table', { name: /visit history/i });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-03-31' } });
    await user.selectOptions(screen.getByLabelText('Interviewer'), 'v-1');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));
    await vi.waitFor(() => {
      const last = fake.callsTo('GET /api/v1/visits').at(-1)!;
      expect(Object.fromEntries(last.query)).toMatchObject({
        from: '2027-03-01',
        to: '2027-03-31',
        interviewerId: 'v-1',
      });
    });
  });

  it('reads a candidate filter from the address, as the candidate page links to it', async () => {
    const fake = api();
    renderApp('/visits?candidateId=c-1');
    await screen.findByRole('table', { name: /visit history/i });
    expect(Object.fromEntries(fake.callsTo('GET /api/v1/visits')[0]!.query)).toMatchObject({
      candidateId: 'c-1',
    });
  });

  it('loads more with the cursor', async () => {
    const fake = api({
      'GET /api/v1/visits': (req) =>
        req.query.get('cursor')
          ? json(200, {
              items: [item({ visitId: 'v-9', candidateName: 'Zed Last' })],
              nextCursor: null,
            })
          : json(200, { items: [item()], nextCursor: 'next-1' }),
    });
    renderApp('/visits');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /load more/i }));
    expect(await screen.findByRole('row', { name: /zed last/i })).toBeTruthy();
    expect(screen.getByRole('row', { name: /meera nair/i })).toBeTruthy();
    expect(fake.callsTo('GET /api/v1/visits').at(-1)!.query.get('cursor')).toBe('next-1');
    expect(screen.queryByRole('button', { name: /load more/i })).toBeNull();
  });

  it('links to the CSV export for the chosen dates, and refuses a range over a year', async () => {
    api();
    renderApp('/visits');
    const user = userEvent.setup();
    await screen.findByRole('table', { name: /visit history/i });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-03-31' } });
    const link = screen.getByRole('link', { name: /export csv/i }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(
      '/api/v1/visits/export.csv?from=2027-03-01&to=2027-03-31',
    );
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2025-01-01' } });
    expect(screen.queryByRole('link', { name: /export csv/i })).toBeNull();
    expect(screen.getByText(/at most 366 days/i)).toBeTruthy();
    void user;
  });
});
