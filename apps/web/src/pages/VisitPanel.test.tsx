// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-VIS-08, 12, TC-EXT-05, 11, TC-INT delay (T-VIS-11, T-EXT-06, RV-M2-02): the visit panel on an
// interview's page: check in, extend, delay, check out and correct.

afterEach(() => vi.unstubAllGlobals());

const interview = (over: Record<string, unknown> = {}) => ({
  id: 'i-1',
  candidateId: 'c-1',
  interviewerId: 'v-1',
  assignedTaId: 'u-1',
  start: '2027-03-10T04:30:00.000Z',
  durationMinutes: 45,
  effectiveEnd: '2027-03-10T05:15:00.000Z',
  status: 'scheduled',
  cancelReason: null,
  rescheduleReason: null,
  rescheduledFromId: null,
  rescheduledToId: null,
  round: null,
  location: null,
  notes: null,
  pastReason: null,
  version: 1,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  ...over,
});
const history = (over: Record<string, unknown> | null) => ({
  items: over
    ? [
        {
          visitId: 'v-1',
          interviewId: 'i-1',
          candidateId: 'c-1',
          candidateName: 'Meera Nair',
          interviewerName: 'Dev Patel',
          scheduledStart: '2027-03-10T04:30:00.000Z',
          scheduledMinutes: 45,
          effectiveEnd: '2027-03-10T05:15:00.000Z',
          checkedInAt: '2027-03-10T04:35:00.000Z',
          checkedOutAt: null,
          actualMinutes: 20,
          overrunMinutes: 0,
          extensionsUsed: 0,
          lateMinutes: 5,
          status: 'in',
          voidReason: null,
          corrections: 0,
          ...over,
        },
      ]
    : [],
  nextCursor: null,
});

function api(
  visit: Record<string, unknown> | null,
  extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {},
) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () =>
      json(200, { officeTimeZone: 'Asia/Kolkata', maxExtensions: 2 }),
    'GET /api/v1/interviewers': () =>
      json(200, {
        items: [{ id: 'v-1', name: 'Dev Patel', email: null, active: true, version: 1 }],
      }),
    'GET /api/v1/users': () => json(200, [{ id: 'u-1', displayName: 'Asha Rao' }]),
    'GET /api/v1/candidates/c-1': () =>
      json(200, {
        id: 'c-1',
        fullName: 'Meera Nair',
        email: null,
        phone: null,
        mergedInto: null,
        anonymised: false,
        version: 1,
        createdAt: 'x',
        updatedAt: 'x',
      }),
    'GET /api/v1/interviews/i-1': () => json(200, interview()),
    'GET /api/v1/candidates/c-1/visits': () => json(200, history(visit)),
    ...extra,
  });
}
const panel = async () => await screen.findByRole('region', { name: /visit/i });

describe('Expected', () => {
  it('shows it is not checked in and opens the check-in dialog', async () => {
    const fake = api(null, {
      'POST /api/v1/interviews/i-1/check-in': () =>
        json(201, {
          visit: {
            id: 'v-1',
            interviewId: 'i-1',
            candidateId: 'c-1',
            checkedInAt: '2027-03-10T04:28:00.000Z',
            noticeShown: false,
            earlyConfirmed: false,
            lateMinutes: 0,
          },
          alreadyCheckedIn: false,
        }),
    });
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    const region = await panel();
    expect(within(region).getByText(/not checked in/i)).toBeTruthy();
    await user.click(within(region).getByRole('button', { name: /^check in$/i }));
    const dialog = await screen.findByRole('dialog', { name: /check in meera nair/i });
    await user.click(within(dialog).getByRole('button', { name: /^check in$/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/interviews/i-1/check-in')).toHaveLength(1),
    );
    expect(within(region).queryByRole('button', { name: /extend/i })).toBeNull();
  });
});

describe('IN: extend (TC-EXT-05, 11)', () => {
  it('shows how many are used and extends once', async () => {
    const fake = api(
      {},
      {
        'POST /api/v1/interviews/i-1/extensions': () =>
          json(201, {
            interviewId: 'i-1',
            effectiveEnd: '2027-03-10T05:30:00.000Z',
            extensionsUsed: 1,
            extensionsRemaining: 1,
          }),
      },
    );
    const { container } = renderApp('/interviews/i-1');
    const user = userEvent.setup();
    const region = await panel();
    expect(within(region).getByText(/IN since/)).toBeTruthy();
    expect(within(region).getByText(/0 of 2 extensions used/i)).toBeTruthy();
    await expectNoAxeViolations(container);
    await user.click(within(region).getByRole('button', { name: /extend by 15 minutes/i }));
    const dialog = await screen.findByRole('dialog', { name: /extend/i });
    expect(within(dialog).getByText(/extension 1 of 2/i)).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/reason \(optional\)/i), 'Mid-exercise');
    await user.click(within(dialog).getByRole('button', { name: /^extend$/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/interviews/i-1/extensions')).toHaveLength(1),
    );
    const post = fake.callsTo('POST /api/v1/interviews/i-1/extensions')[0]!;
    expect(post.body).toEqual({ reason: 'Mid-exercise' });
    expect(post.headers.get('idempotency-key')).toBeTruthy();
    expect(await screen.findByText(/extended to/i)).toBeTruthy();
  });

  it('disables Extend at the limit and says why', async () => {
    api({ extensionsUsed: 2 });
    renderApp('/interviews/i-1');
    const region = await panel();
    const button = within(region).getByRole('button', {
      name: /extend by 15 minutes/i,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(within(region).getByText(/both extensions used/i)).toBeTruthy();
  });

  it('names an overlap and extends anyway after confirmation, with the same key', async () => {
    let first = true;
    const fake = api(
      {},
      {
        'POST /api/v1/interviews/i-1/extensions': () => {
          if (first) {
            first = false;
            return problem(
              409,
              'confirmation_required',
              'The extra time overlaps another interview.',
              {
                warnings: [
                  {
                    code: 'interview_overlap',
                    matches: [
                      {
                        interviewId: 'i-2',
                        with: 'interviewer',
                        candidateName: 'Anil Rao',
                        interviewerName: 'Dev Patel',
                        start: '2027-03-10T05:20:00.000Z',
                        end: '2027-03-10T06:00:00.000Z',
                      },
                    ],
                  },
                ],
              },
            );
          }
          return json(201, {
            interviewId: 'i-1',
            effectiveEnd: '2027-03-10T05:30:00.000Z',
            extensionsUsed: 1,
            extensionsRemaining: 1,
          });
        },
      },
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /extend by 15 minutes/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^extend$/i }));
    expect(await within(dialog).findByText(/Anil Rao/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: /extend anyway/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/interviews/i-1/extensions')).toHaveLength(2),
    );
    const [one, two] = fake.callsTo('POST /api/v1/interviews/i-1/extensions');
    expect(two!.body).toEqual({ confirm: ['interview_overlap'] });
    expect(two!.headers.get('idempotency-key')).toBe(one!.headers.get('idempotency-key'));
  });

  it('shows the limit message if the server says both were used', async () => {
    api(
      {},
      {
        'POST /api/v1/interviews/i-1/extensions': () =>
          problem(
            409,
            'extension_limit_reached',
            'This interview has already been extended twice.',
          ),
      },
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /extend by 15 minutes/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^extend$/i }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/extended twice/i);
  });
});

describe('IN: check out, delay, correct (TC-VIS-08, 12)', () => {
  it('checks out after a confirmation, without sending a time', async () => {
    const fake = api(
      {},
      {
        'POST /api/v1/interviews/i-1/check-out': () =>
          json(200, { id: 'v-1', checkedOutAt: '2027-03-10T05:00:00.000Z' }),
      },
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /^check out$/i }));
    const dialog = await screen.findByRole('dialog', { name: /check out meera nair/i });
    await user.click(within(dialog).getByRole('button', { name: /^check out$/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/interviews/i-1/check-out')).toHaveLength(1),
    );
    expect(fake.callsTo('POST /api/v1/interviews/i-1/check-out')[0]!.body).toEqual({});
  });

  it('delays the slot by a number of minutes with a reason', async () => {
    const fake = api({}, { 'POST /api/v1/interviews/i-1/delay': () => json(200, interview()) });
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /interviewer is late/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/minutes/i), '20');
    await user.type(within(dialog).getByLabelText(/^reason$/i), 'Panel ran over');
    await user.click(within(dialog).getByRole('button', { name: /move the slot/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/interviews/i-1/delay')).toHaveLength(1),
    );
    expect(fake.callsTo('POST /api/v1/interviews/i-1/delay')[0]!.body).toEqual({
      minutes: 20,
      reason: 'Panel ran over',
    });
  });

  it('refuses a correction without a reason, then voids with one', async () => {
    const fake = api(
      {},
      {
        'POST /api/v1/visits/v-1/corrections': () =>
          json(200, { visit: { id: 'v-1' }, correction: { kind: 'void' } }),
      },
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /correct this visit/i }));
    const dialog = await screen.findByRole('dialog', { name: /correct this visit/i });
    await user.selectOptions(within(dialog).getByLabelText(/what to correct/i), 'void');
    await user.click(within(dialog).getByRole('button', { name: /save correction/i }));
    expect(await within(dialog).findByText(/at least 3 characters/i)).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/visits/v-1/corrections')).toHaveLength(0);
    await user.type(within(dialog).getByLabelText(/^reason$/i), 'Wrong person');
    await user.click(within(dialog).getByRole('button', { name: /save correction/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/visits/v-1/corrections')).toHaveLength(1),
    );
    expect(fake.callsTo('POST /api/v1/visits/v-1/corrections')[0]!.body).toEqual({
      kind: 'void',
      reason: 'Wrong person',
    });
  });

  it('corrects a check-in time in the office zone', async () => {
    const fake = api(
      {},
      {
        'POST /api/v1/visits/v-1/corrections': () =>
          json(200, { visit: { id: 'v-1' }, correction: { kind: 'check_in_time' } }),
      },
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(within(await panel()).getByRole('button', { name: /correct this visit/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/what to correct/i), 'check_in_time');
    fireEvent.change(within(dialog).getByLabelText(/new date/i), {
      target: { value: '2027-03-10' },
    });
    fireEvent.change(within(dialog).getByLabelText(/new time/i), { target: { value: '10:02' } });
    await user.type(within(dialog).getByLabelText(/^reason$/i), 'Entered late');
    await user.click(within(dialog).getByRole('button', { name: /save correction/i }));
    await vi.waitFor(() =>
      expect(fake.callsTo('POST /api/v1/visits/v-1/corrections')).toHaveLength(1),
    );
    expect(fake.callsTo('POST /api/v1/visits/v-1/corrections')[0]!.body).toEqual({
      kind: 'check_in_time',
      checkedInAt: '2027-03-10T04:32:00.000Z',
      reason: 'Entered late',
    });
  });
});

describe('OUT', () => {
  it('says "1 minute", not "1 minutes"', async () => {
    api({
      status: 'out',
      checkedOutAt: '2027-03-10T04:36:00.000Z',
      actualMinutes: 1,
      lateMinutes: 1,
    });
    renderApp('/interviews/i-1');
    const region = await panel();
    expect(within(region).getByText(/after 1 minute\./)).toBeTruthy();
  });

  it('shows the times and offers only a correction', async () => {
    api({ status: 'out', checkedOutAt: '2027-03-10T05:00:00.000Z' });
    renderApp('/interviews/i-1');
    const region = await panel();
    expect(within(region).getByText(/OUT at/)).toBeTruthy();
    expect(within(region).queryByRole('button', { name: /extend|check out/i })).toBeNull();
    expect(within(region).getByRole('button', { name: /correct this visit/i })).toBeTruthy();
  });
});
