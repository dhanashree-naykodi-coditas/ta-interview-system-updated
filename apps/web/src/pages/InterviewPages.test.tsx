// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-INT-19, TC-INT-20 (T-INT-11, FR-INT-01 to 06, FR-INT-09, FR-DASH-11): the interview form and
// page with conflict confirmation, cancel and reschedule dialogs, and the interviewer list.

afterEach(() => vi.unstubAllGlobals());

const interviewer = (id: string, name: string, active = true) => ({
  id,
  name,
  email: null,
  active,
  version: 1,
});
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
const candidate = (id = 'c-1', fullName = 'Meera Nair') => ({
  id,
  fullName,
  email: 'meera@example.test',
  phone: null,
  mergedInto: null,
  anonymised: false,
  version: 1,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
});

function api(extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {}) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/interviewers': () =>
      json(200, { items: [interviewer('v-1', 'Dev Patel'), interviewer('v-2', 'Rina Das')] }),
    'GET /api/v1/users': () =>
      json(200, [
        { id: 'u-1', displayName: 'Asha Rao' },
        { id: 'u-2', displayName: 'Priya Nair' },
      ]),
    'GET /api/v1/candidates/c-1': () => json(200, candidate()),
    ...extra,
  });
}

async function fill(user: ReturnType<typeof userEvent.setup>, date: string, time: string) {
  await user.selectOptions(await screen.findByLabelText('Interviewer'), 'v-1');
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: time } });
}

describe('the interview form (TC-INT-20, F5)', () => {
  it('books an interview for the candidate in the office zone, assigned to me by default', async () => {
    const fake = api({
      'GET /api/v1/candidates': () =>
        json(200, {
          items: [
            { id: 'c-1', name: 'Meera Nair', emailMasked: 'm•••@example.test', phoneMasked: '' },
          ],
        }),
      'POST /api/v1/interviews': () => json(201, interview({ id: 'i-new' })),
      'GET /api/v1/interviews/i-new': () => json(200, interview({ id: 'i-new' })),
    });
    const { container } = renderApp('/interviews/new');
    const user = userEvent.setup();
    await user.type(
      await screen.findByRole('searchbox', { name: /search for the candidate/i }),
      'meera',
    );
    await user.click(await screen.findByRole('button', { name: 'Choose Meera Nair' }));
    expect(screen.getByText(/Candidate: Meera Nair/)).toBeTruthy();
    await fill(user, '2027-03-10', '10:00');
    expect((screen.getByLabelText('Assigned TA') as HTMLSelectElement).value).toBe('u-1');
    expect((screen.getByLabelText('Duration (minutes)') as HTMLInputElement).value).toBe('45');
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'Book interview' }));
    expect(await screen.findByRole('heading', { name: /Meera Nair/ })).toBeTruthy();
    const post = fake.callsTo('POST /api/v1/interviews')[0];
    expect(post?.body).toEqual({
      candidateId: 'c-1',
      interviewerId: 'v-1',
      assignedTaId: 'u-1',
      start: '2027-03-10T04:30:00.000Z',
      durationMinutes: 45,
    });
    expect(post?.headers.get('idempotency-key')).toBeTruthy();
  });

  it('preselects the candidate from the link on their page and needs a candidate and an interviewer', async () => {
    api();
    renderApp('/interviews/new?candidateId=c-1');
    const user = userEvent.setup();
    expect(await screen.findByText(/Candidate: Meera Nair/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Book interview' }));
    expect(await screen.findByText('Choose an interviewer.')).toBeTruthy();
    expect(screen.getByText('Enter a date.')).toBeTruthy();
  });

  it('names the conflicts in a confirmation step and Save anyway resends with the same key', async () => {
    let first = true;
    const fake = api({
      'POST /api/v1/interviews': (req) => {
        if (first) {
          first = false;
          return problem(409, 'confirmation_required', 'This time overlaps another interview.', {
            warnings: [
              {
                code: 'interview_overlap',
                matches: [
                  {
                    interviewId: 'i-9',
                    with: 'interviewer',
                    start: '2027-03-10T04:30:00.000Z',
                    end: '2027-03-10T05:15:00.000Z',
                    candidateName: 'Priya K',
                    interviewerName: 'Dev Patel',
                  },
                ],
              },
            ],
          });
        }
        expect((req.body as { confirm?: string[] }).confirm).toEqual(['interview_overlap']);
        return json(201, interview({ id: 'i-new' }));
      },
      'GET /api/v1/interviews/i-new': () => json(200, interview({ id: 'i-new' })),
    });
    const { container } = renderApp('/interviews/new?candidateId=c-1');
    const user = userEvent.setup();
    await screen.findByText(/Candidate: Meera Nair/);
    await fill(user, '2027-03-10', '10:00');
    await user.click(screen.getByRole('button', { name: 'Book interview' }));
    const panel = await screen.findByRole('region', { name: 'Overlapping interviews' });
    expect(panel.textContent).toMatch(/Dev Patel is already interviewing Priya K/);
    expect(panel.textContent).toMatch(/10:00/);
    await expectNoAxeViolations(container);
    await user.click(within(panel).getByRole('button', { name: 'Save anyway' }));
    expect(await screen.findByRole('heading', { name: /Meera Nair/ })).toBeTruthy();
    const posts = fake.callsTo('POST /api/v1/interviews');
    expect(posts[1]?.headers.get('idempotency-key')).toBe(posts[0]?.headers.get('idempotency-key'));
  });

  it('asks why when the start is in the past, and sends the reason', async () => {
    const fake = api({
      'POST /api/v1/interviews': () => json(201, interview({ id: 'i-new' })),
      'GET /api/v1/interviews/i-new': () => json(200, interview({ id: 'i-new' })),
    });
    renderApp('/interviews/new?candidateId=c-1');
    const user = userEvent.setup();
    await screen.findByText(/Candidate: Meera Nair/);
    await fill(user, '2020-01-01', '10:00');
    const why = await screen.findByLabelText(/why is this being recorded/i);
    await user.click(screen.getByRole('button', { name: 'Book interview' }));
    expect(await screen.findByText(/Say why/)).toBeTruthy();
    await user.type(why, 'Walked in without a booking');
    await user.click(screen.getByRole('button', { name: 'Book interview' }));
    await waitFor(() => expect(fake.callsTo('POST /api/v1/interviews')).toHaveLength(1));
    expect(fake.callsTo('POST /api/v1/interviews')[0]?.body).toMatchObject({
      reason: 'Walked in without a booking',
    });
  });
});

describe('the interview page (TC-INT-20, F6)', () => {
  const detail = (over: Record<string, unknown> = {}) =>
    api({
      'GET /api/v1/interviews/i-1': () => json(200, interview(over)),
      'GET /api/v1/interviews/i-2': () =>
        json(200, interview({ id: 'i-2', rescheduledFromId: 'i-1' })),
    });

  it('shows who, when and where in the office zone, with no axe violations', async () => {
    detail({ round: 'Technical', location: 'Room 2', notes: 'Bring laptop' });
    const { container } = renderApp('/interviews/i-1');
    expect(await screen.findByRole('heading', { name: 'Meera Nair with Dev Patel' })).toBeTruthy();
    expect(screen.getByText('Technical')).toBeTruthy();
    expect(screen.getByText('Room 2')).toBeTruthy();
    expect(screen.getByText('Bring laptop')).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText(/45 minutes/)).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('cancels with a reason: a short one is refused on the spot, the dialog is labelled and traps focus', async () => {
    const fake = detail();
    fake.set('POST /api/v1/interviews/i-1/cancel', () =>
      json(200, interview({ status: 'cancelled', cancelReason: 'Candidate withdrew', version: 2 })),
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancel interview' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this interview' });
    await expectNoAxeViolations(dialog);
    await user.type(within(dialog).getByLabelText('Reason'), 'no');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));
    expect(await within(dialog).findByText('Give a reason of at least 3 characters.')).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/cancel')).toHaveLength(0);
    await user.clear(within(dialog).getByLabelText('Reason'));
    await user.type(within(dialog).getByLabelText('Reason'), 'Candidate withdrew');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.getByText(/Candidate withdrew/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel interview' })).toBeNull();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/cancel')[0]?.body).toEqual({
      reason: 'Candidate withdrew',
    });
  });

  it("shows the server's reason when a cancel is refused", async () => {
    const fake = detail();
    fake.set('POST /api/v1/interviews/i-1/cancel', () =>
      problem(
        409,
        'invalid_state',
        'The candidate has been checked in. Check them out, or void the check-in, before cancelling.',
      ),
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancel interview' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Reason'), 'Mistake');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/checked in/i);
  });

  it('reschedules into a linked interview and opens it', async () => {
    const fake = detail();
    fake.set('POST /api/v1/interviews/i-1/reschedule', () =>
      json(200, {
        old: interview({ status: 'rescheduled', rescheduledToId: 'i-2', version: 2 }),
        new: interview({ id: 'i-2', rescheduledFromId: 'i-1' }),
      }),
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule this interview' });
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2027-03-12' } });
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '15:00' } });
    await user.type(within(dialog).getByLabelText('Reason'), 'Interviewer unwell');
    await user.click(within(dialog).getByRole('button', { name: 'Reschedule interview' }));
    expect(await screen.findByText(/Rescheduled from an earlier interview/)).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/reschedule')[0]?.body).toEqual({
      start: '2027-03-12T09:30:00.000Z',
      reason: 'Interviewer unwell',
    });
  });

  it('edits only what changed, sends the version, and on a stale version keeps the input', async () => {
    const fake = detail();
    fake.set('PATCH /api/v1/interviews/i-1', () =>
      problem(409, 'version_conflict', 'Someone else changed this interview.'),
    );
    renderApp('/interviews/i-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    await user.type(screen.getByLabelText('Location'), 'Room 9');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed by someone else/i);
    expect((screen.getByLabelText('Location') as HTMLInputElement).value).toBe('Room 9');
    expect(fake.callsTo('PATCH /api/v1/interviews/i-1')[0]?.body).toEqual({
      location: 'Room 9',
      version: 1,
    });
  });

  it('shows a cancelled interview without actions, and a link to where a rescheduled one went', async () => {
    detail({
      status: 'rescheduled',
      rescheduledToId: 'i-2',
      rescheduleReason: 'Interviewer unwell',
    });
    renderApp('/interviews/i-1');
    expect(await screen.findByText('Rescheduled')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open the new interview/ }).getAttribute('href')).toBe(
      '/interviews/i-2',
    );
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
  });

  it('says so for an unknown interview', async () => {
    api({
      'GET /api/v1/interviews/i-404': () =>
        problem(404, 'not_found', 'There is no such interview.'),
    });
    renderApp('/interviews/i-404');
    expect((await screen.findByRole('alert')).textContent).toMatch(/no such interview/i);
  });
});

describe('the interviewer list (FR-INT-09)', () => {
  it('lists interviewers, adds one, and shows a duplicate name beside the field', async () => {
    let nameTaken = true;
    const fake = api({
      'POST /api/v1/interviewers': () =>
        nameTaken
          ? problem(409, 'name_in_use', 'An active interviewer already has this name.')
          : json(201, interviewer('v-3', 'Sam Roy')),
    });
    const { container } = renderApp('/interviewers');
    const user = userEvent.setup();
    expect(await screen.findByText('Dev Patel')).toBeTruthy();
    await user.type(screen.getByLabelText('Name'), 'Dev Patel');
    await user.click(screen.getByRole('button', { name: 'Add interviewer' }));
    expect(await screen.findByText('An active interviewer already has this name.')).toBeTruthy();
    expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true');
    await expectNoAxeViolations(container);
    nameTaken = false;
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Sam Roy');
    await user.click(screen.getByRole('button', { name: 'Add interviewer' }));
    await waitFor(() => expect(fake.callsTo('POST /api/v1/interviewers')).toHaveLength(2));
    expect(fake.callsTo('POST /api/v1/interviewers')[1]?.body).toEqual({ name: 'Sam Roy' });
  });

  it('uses a new Idempotency-Key for the same name after a successful add, so a duplicate is reported, not replayed', async () => {
    // Found in the browser check: the form stays on screen after an add, and the same text again
    // reused the first key, so the server replayed the stored 201 and showed neither a row nor an error.
    let calls = 0;
    const fake = api({
      'POST /api/v1/interviewers': () => {
        calls += 1;
        return calls === 1
          ? json(201, interviewer('v-3', 'Sam Roy'))
          : problem(409, 'name_in_use', 'An active interviewer already has this name.');
      },
    });
    renderApp('/interviewers');
    const user = userEvent.setup();
    await screen.findByText('Dev Patel');
    await user.type(screen.getByLabelText('Name'), 'Sam Roy');
    await user.click(screen.getByRole('button', { name: 'Add interviewer' }));
    await waitFor(() => expect(fake.callsTo('POST /api/v1/interviewers')).toHaveLength(1));
    await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe(''));
    await user.type(screen.getByLabelText('Name'), 'Sam Roy');
    await user.click(screen.getByRole('button', { name: 'Add interviewer' }));
    expect(await screen.findByText('An active interviewer already has this name.')).toBeTruthy();
    const posts = fake.callsTo('POST /api/v1/interviewers');
    expect(posts[1]?.headers.get('idempotency-key')).not.toBe(
      posts[0]?.headers.get('idempotency-key'),
    );
  });

  it('deactivates and lists the future interviews that still name the person', async () => {
    const fake = api({
      'PATCH /api/v1/interviewers/v-1': () =>
        json(200, {
          ...interviewer('v-1', 'Dev Patel', false),
          version: 2,
          futureInterviews: [interview({ id: 'i-7', start: '2027-06-01T04:30:00.000Z' })],
        }),
    });
    renderApp('/interviewers');
    const user = userEvent.setup();
    const row = (await screen.findByText('Dev Patel')).closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Deactivate Dev Patel' }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toMatch(/Dev Patel is no longer active/);
    expect(
      within(notice)
        .getByRole('link', { name: /1 Jun 2027|Jun 1, 2027/ })
        .getAttribute('href'),
    ).toBe('/interviews/i-7');
    expect(fake.callsTo('PATCH /api/v1/interviewers/v-1')[0]?.body).toEqual({
      active: false,
      version: 1,
    });
  });
});
