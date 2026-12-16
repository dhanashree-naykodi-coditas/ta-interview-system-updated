// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS } from '@ta/contracts';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-AUD-07 (T-AUD-06, FR-AUD-04, FR-DASH-11): the audit screen with data, no match, an error, paging.

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const record = (n: number, over: Record<string, unknown> = {}) => ({
  id: String(1000 - n),
  occurredAt: new Date(Date.UTC(2026, 11, 16, 9, 30 - n)).toISOString(),
  actorType: 'user',
  actorLabel: 'asha.rao',
  action: 'setting.changed',
  targetType: 'setting',
  targetId: 'lockout_minutes',
  before: { value: 15 },
  after: { value: 45 },
  reason: null,
  requestId: `req-${n}`,
  ...over,
});

function setup(audit: (q: URLSearchParams) => Response | Promise<Response>) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/audit': (req) => audit(req.query),
  });
}

describe('with data', () => {
  it('shows a captioned table, newest first, in the office time zone, and has no axe violations', async () => {
    setup(() =>
      json(200, {
        items: [
          record(0),
          record(1, {
            actorType: 'operator',
            actorLabel: 'svc-ops / Asha Rao',
            action: 'user.created',
            targetType: 'user',
            targetId: 'u-9',
            before: null,
            after: { username: 'priya.nair' },
            reason: 'New joiner',
          }),
        ],
        nextCursor: null,
      }),
    );
    const { container } = renderApp('/audit');
    const table = await screen.findByRole('table', { name: 'Audit log' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['When', 'Who', 'Action', 'Target', 'Reason', 'Details']);
    for (const h of within(table).getAllByRole('columnheader'))
      expect(h.getAttribute('scope')).toBe('col');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText(/setting\.changed/)).toBeTruthy();
    // 09:30 UTC is 15:00 in Asia/Kolkata (shown as 3:00 PM in a 12-hour locale)
    expect(rows[0]?.textContent).toMatch(/15:00|3:00/);
    expect(screen.getByText('Times are shown in Asia/Kolkata.')).toBeTruthy();
    expect(rows[1]?.textContent).toContain('svc-ops / Asha Rao');
    expect(rows[1]?.textContent).toContain('Operator'); // the actor type is words, not just a colour or icon
    expect(rows[1]?.textContent).toContain('New joiner');
    await expectNoAxeViolations(container);
  });

  it('labels every cell with its column, so a phone-sized card still says what each value is', async () => {
    setup(() => json(200, { items: [record(0)], nextCursor: null }));
    renderApp('/audit');
    const table = await screen.findByRole('table', { name: 'Audit log' });
    const headings = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    const cells = [...table.querySelectorAll('tbody td')];
    expect(cells.map((c) => c.getAttribute('data-label'))).toEqual(
      headings.slice(headings.length - cells.length),
    );
    expect(cells).toHaveLength(headings.length);
  });

  it('puts before and after behind a labelled disclosure, as text', async () => {
    setup(() => json(200, { items: [record(0)], nextCursor: null }));
    renderApp('/audit');
    const row = (await screen.findAllByRole('row'))[1]!;
    const details = within(row).getByText('Show details');
    expect(row.textContent).not.toContain('"value": 45');
    await userEvent.click(details);
    expect(row.textContent).toContain('"value": 15');
    expect(row.textContent).toContain('"value": 45');
    expect(row.textContent).toContain('req-0'); // the request id, for support
  });

  it('pages with Load more using the cursor, announces it, and hides the button on the last page', async () => {
    const api = setup((q) =>
      q.get('cursor') === '951'
        ? json(200, { items: [record(60, { id: '900' })], nextCursor: null })
        : json(200, { items: Array.from({ length: 50 }, (_, i) => record(i)), nextCursor: '951' }),
    );
    renderApp('/audit');
    await screen.findByRole('table');
    expect(screen.getAllByRole('row')).toHaveLength(51);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await vi.waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(52));
    expect(api.callsTo('GET /api/v1/audit').at(-1)?.query.get('cursor')).toBe('951');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/51 records/);
  });
});

describe('filters', () => {
  it('offers every action in the catalogue, and sends only the filters that are filled in', async () => {
    const api = setup(() => json(200, { items: [], nextCursor: null }));
    renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    const select = screen.getByLabelText('Action') as HTMLSelectElement;
    expect(select.options.length).toBe(AUDIT_ACTIONS.length + 1); // plus "Any action"
    // The first request goes out after the heading renders; wait for it rather than assume it did.
    await waitFor(() => expect(api.callsTo('GET /api/v1/audit').length).toBeGreaterThan(0));
    expect(api.callsTo('GET /api/v1/audit')[0]?.query.toString()).toBe('limit=50');
    await userEvent.selectOptions(select, 'user.created');
    await userEvent.type(screen.getByLabelText('Target type'), 'user');
    await userEvent.type(screen.getByLabelText('Actor ID'), '  ');
    await userEvent.type(screen.getByLabelText('From'), '2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await vi.waitFor(() => expect(api.callsTo('GET /api/v1/audit').length).toBe(2));
    const q = api.callsTo('GET /api/v1/audit')[1]!.query;
    expect(q.get('action')).toBe('user.created');
    expect(q.get('targetType')).toBe('user');
    expect(q.has('actorId')).toBe(false);
    expect(new Date(q.get('from') ?? '').getTime()).toBe(new Date('2026-12-01T00:00:00').getTime());
    expect(q.has('to')).toBe(false);
  });

  it('refuses a From date after To, naming the field, without asking the server', async () => {
    const api = setup(() => json(200, { items: [], nextCursor: null }));
    renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    await userEvent.type(screen.getByLabelText('From'), '2026-12-10');
    await userEvent.type(screen.getByLabelText('To'), '2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    const from = screen.getByLabelText('From');
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(from.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'From must not be after To.',
    );
    expect(api.callsTo('GET /api/v1/audit')).toHaveLength(1);
  });

  it('clears the filters and reloads the full list', async () => {
    const api = setup(() => json(200, { items: [], nextCursor: null }));
    renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    await userEvent.type(screen.getByLabelText('Target ID'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await vi.waitFor(() => expect(api.callsTo('GET /api/v1/audit').length).toBe(2));
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await vi.waitFor(() => expect(api.callsTo('GET /api/v1/audit').length).toBe(3));
    expect((screen.getByLabelText('Target ID') as HTMLInputElement).value).toBe('');
    expect(api.callsTo('GET /api/v1/audit')[2]?.query.has('targetId')).toBe(false);
  });
});

describe('the states every screen defines (FR-DASH-11)', () => {
  it('says there is nothing to show, and says whether filters are the reason', async () => {
    setup(() => json(200, { items: [], nextCursor: null }));
    renderApp('/audit');
    expect(await screen.findByText('There are no audit records yet.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Target ID'), 'zzz');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('No audit records match these filters.')).toBeTruthy();
  });

  it('shows a loading skeleton only after 300 ms, with aria-busy on the region', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    let release: (r: Response) => void = () => undefined;
    setup(() => new Promise<Response>((resolve) => (release = resolve)) as unknown as Response);
    renderApp('/audit');
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    const region = screen.getByRole('region', { name: 'Audit records' });
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByTestId('skeleton')).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    expect(screen.getByTestId('skeleton')).toBeTruthy();
    await act(async () => {
      release(json(200, { items: [], nextCursor: null }));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByRole('region', { name: 'Audit records' }).getAttribute('aria-busy')).toBe(
      'false',
    );
  });

  it('shows the server message, a Retry button and the request id, and Retry works', async () => {
    let fail = true;
    const api = setup(() =>
      fail
        ? problem(500, 'internal_error', 'Something went wrong on our side.', {
            requestId: 'req-abc',
          })
        : json(200, { items: [record(0)], nextCursor: null }),
    );
    renderApp('/audit');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Something went wrong on our side.');
    expect(alert.textContent).toContain('req-abc');
    expect(alert.textContent).not.toContain('internal_error');
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(api.callsTo('GET /api/v1/audit')).toHaveLength(2);
  });

  it('says when the network is down and keeps the filters', async () => {
    const api = setup(() => json(200, { items: [], nextCursor: null }));
    renderApp('/audit');
    await screen.findByRole('heading', { level: 1, name: 'Audit log' });
    await userEvent.type(screen.getByLabelText('Target ID'), 'abc');
    api.set('GET /api/v1/audit', () => {
      throw new TypeError('Failed to fetch');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/offline/i);
    expect((screen.getByLabelText('Target ID') as HTMLInputElement).value).toBe('abc');
  });
});
