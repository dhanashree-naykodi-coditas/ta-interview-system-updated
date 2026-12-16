// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations, renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, problem, sessionView } from '../../test/support/fake-api.js';

// TC-CAND-11, TC-CAND-12 (T-CAND-09, FR-CAND-01 to 04, FR-DASH-11): search, create with the duplicate
// panel, detail with edit and merge. Synthetic data only.

afterEach(() => vi.unstubAllGlobals());

const view = (over: Record<string, unknown> = {}) => ({
  id: 'c-1',
  fullName: 'Asha Rao',
  email: 'asha@example.test',
  phone: '+919876543210',
  mergedInto: null,
  anonymised: false,
  version: 3,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  ...over,
});
const item = (id: string, name: string) => ({
  id,
  name,
  emailMasked: 'a•••@example.test',
  phoneMasked: '.........210',
});

function api(extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {}) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/interviews': () => json(200, { items: [] }),
    ...extra,
  });
}

describe('searching (TC-CAND-11)', () => {
  it('asks for at least two characters without calling the API, then lists masked results', async () => {
    const fake = api({
      'GET /api/v1/candidates': () =>
        json(200, { items: [item('c-1', 'Asha Rao'), item('c-2', 'Asha Rau')] }),
    });
    const { container } = renderApp('/candidates');
    const user = userEvent.setup();
    const box = await screen.findByRole('searchbox', { name: /name, email or phone/i });
    await user.type(box, 'a');
    expect(screen.getByText(/at least 2 characters/i)).toBeTruthy();
    expect(fake.callsTo('GET /api/v1/candidates')).toHaveLength(0);

    await user.type(box, 'sha');
    const list = await screen.findByRole('list', { name: 'Candidates found' });
    const links = within(list).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Asha Rao', 'Asha Rau']);
    expect(links[0]?.getAttribute('href')).toBe('/candidates/c-1');
    expect(within(list).getAllByText(/a•••@example\.test/)).toHaveLength(2);
    expect(fake.callsTo('GET /api/v1/candidates').at(-1)?.query.get('q')).toBe('asha');
    await expectNoAxeViolations(container);
  });

  it('says what to do when nothing matches, and offers to retry on an error', async () => {
    let fail = true;
    api({
      'GET /api/v1/candidates': (req) => {
        if (req.query.get('q') === 'xyz') return json(200, { items: [] });
        return fail
          ? problem(500, 'internal_error', 'Something went wrong.')
          : json(200, { items: [item('c-1', 'Boom Rao')] });
      },
    });
    renderApp('/candidates');
    const user = userEvent.setup();
    const box = await screen.findByRole('searchbox');
    await user.type(box, 'xyz');
    expect(await screen.findByText(/No candidate matches 'xyz'/)).toBeTruthy();
    await user.clear(box);
    await user.type(box, 'boom');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Something went wrong/);
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Boom Rao' })).toBeTruthy();
  });
});

describe('creating (TC-CAND-12)', () => {
  it('shows a field error beside the field for a missing contact, and keeps what was typed', async () => {
    api({
      'POST /api/v1/candidates': () =>
        problem(422, 'validation_failed', 'One or more fields are invalid.', {
          fieldErrors: [
            {
              field: 'email',
              code: 'contact_required',
              message: 'Enter an email address or a phone number.',
            },
          ],
        }),
    });
    const { container } = renderApp('/candidates/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Vikram Shah');
    await user.click(screen.getByRole('button', { name: 'Save candidate' }));
    const email = await screen.findByLabelText('Email');
    await waitFor(() => expect(email.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('Enter an email address or a phone number.')).toBeTruthy();
    expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Vikram Shah');
    await expectNoAxeViolations(container);
  });

  it('lists likely duplicates, and Create anyway resends with the same key and the acknowledgement', async () => {
    let first = true;
    const fake = api({
      'POST /api/v1/candidates': (req) => {
        if (first) {
          first = false;
          return problem(
            409,
            'confirmation_required',
            'This may be a candidate who is already recorded.',
            {
              warnings: [
                {
                  code: 'possible_duplicate_candidate',
                  matches: [{ ...item('c-9', 'Meera Nair'), reason: 'same_email' }],
                },
              ],
            },
          );
        }
        expect((req.body as { confirm?: string[] }).confirm).toEqual([
          'possible_duplicate_candidate',
        ]);
        return json(201, view({ id: 'c-new', fullName: 'Meera N' }));
      },
      'GET /api/v1/candidates/c-new': () => json(200, view({ id: 'c-new', fullName: 'Meera N' })),
    });
    const { container } = renderApp('/candidates/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Meera N');
    await user.type(screen.getByLabelText('Email'), 'meera@example.test');
    await user.click(screen.getByRole('button', { name: 'Save candidate' }));

    const panel = await screen.findByRole('region', { name: 'Possible duplicate' });
    expect(within(panel).getByText(/Meera Nair/)).toBeTruthy();
    expect(within(panel).getByText(/same email/i)).toBeTruthy();
    expect(
      within(panel)
        .getByRole('link', { name: /Open existing.*Meera Nair/ })
        .getAttribute('href'),
    ).toBe('/candidates/c-9');
    await expectNoAxeViolations(container);

    await user.click(within(panel).getByRole('button', { name: 'Create anyway' }));
    expect(await screen.findByRole('heading', { name: 'Meera N' })).toBeTruthy();
    const posts = fake.callsTo('POST /api/v1/candidates');
    expect(posts).toHaveLength(2);
    expect(posts[0]?.headers.get('idempotency-key')).toBeTruthy();
    expect(posts[1]?.headers.get('idempotency-key')).toBe(posts[0]?.headers.get('idempotency-key'));
  });
});

describe('the candidate page (TC-CAND-12)', () => {
  it("links to this candidate's visit history", async () => {
    api({ 'GET /api/v1/candidates/c-1': () => json(200, view()) });
    renderApp('/candidates/c-1');
    await screen.findByRole('heading', { level: 1, name: 'Asha Rao' });
    const hrefs = screen
      .getAllByRole('link', { name: /visit history/i })
      .map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/visits?candidateId=c-1');
  });

  it('shows the record and its interviews, with no axe violations', async () => {
    api({
      'GET /api/v1/candidates/c-1': () => json(200, view()),
      'GET /api/v1/interviews': () =>
        json(200, {
          items: [
            {
              id: 'i-1',
              candidateId: 'c-1',
              interviewerId: 'v-1',
              status: 'scheduled',
              start: '2027-03-10T04:30:00.000Z',
              durationMinutes: 45,
              effectiveEnd: '2027-03-10T05:15:00.000Z',
              version: 1,
            },
          ],
        }),
    });
    const { container } = renderApp('/candidates/c-1');
    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeTruthy();
    expect(screen.getByText('asha@example.test')).toBeTruthy();
    const link = await screen.findByRole('link', { name: /10 Mar 2027|Mar 10, 2027/ });
    expect(link.getAttribute('href')).toBe('/interviews/i-1');
    await expectNoAxeViolations(container);
  });

  it('saves an edit with the version, and on a stale version keeps the input until the latest is shown', async () => {
    let conflict = true;
    const fake = api({
      'GET /api/v1/candidates/c-1': () =>
        json(200, conflict ? view() : view({ fullName: 'Asha R. Rao', version: 4 })),
      'PATCH /api/v1/candidates/c-1': () =>
        problem(
          409,
          'version_conflict',
          'Someone else changed this candidate. Reload it and try again.',
        ),
    });
    renderApp('/candidates/c-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    const name = screen.getByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'Asha Mine');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/changed by someone else/i);
    expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Asha Mine');
    expect(fake.callsTo('PATCH /api/v1/candidates/c-1')[0]?.body).toMatchObject({
      fullName: 'Asha Mine',
      version: 3,
    });
    conflict = false;
    await user.click(screen.getByRole('button', { name: 'Show the latest' }));
    expect(await screen.findByRole('heading', { name: 'Asha R. Rao' })).toBeTruthy();
  });

  it('merges in two steps: pick the other record, see both, give a reason, confirm', async () => {
    const fake = api({
      'GET /api/v1/candidates/c-1': () => json(200, view()),
      'GET /api/v1/candidates': () =>
        json(200, { items: [item('c-1', 'Asha Rao'), item('c-2', 'Asha Rau')] }),
      'POST /api/v1/candidates/c-1/merge': () =>
        json(200, {
          survivor: view({ id: 'c-2', fullName: 'Asha Rau' }),
          moved: { interviews: 2, visits: 1 },
        }),
      'GET /api/v1/candidates/c-2': () => json(200, view({ id: 'c-2', fullName: 'Asha Rau' })),
    });
    renderApp('/candidates/c-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Merge into another candidate' }));
    await user.type(screen.getByRole('searchbox', { name: /find the record to keep/i }), 'asha');
    const results = await screen.findByRole('list', { name: 'Candidates found' });
    // The record being merged is not offered as its own target.
    expect(within(results).queryByRole('button', { name: /Asha Rao/ })).toBeNull();
    await user.click(within(results).getByRole('button', { name: /Keep Asha Rau/ }));
    expect(screen.getByText(/Asha Rao will be merged into Asha Rau/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Merge candidates' });
    await user.click(confirm);
    expect((await screen.findAllByText(/Give a reason/i)).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Reason for the merge'), 'Same person entered twice');
    await user.click(screen.getByRole('button', { name: 'Merge candidates' }));
    expect(await screen.findByRole('heading', { name: 'Asha Rau' })).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/candidates/c-1/merge')[0]?.body).toEqual({
      intoId: 'c-2',
      reason: 'Same person entered twice',
    });
  });

  it('shows the reason a merge is refused while a candidate is IN', async () => {
    api({
      'GET /api/v1/candidates/c-1': () => json(200, view()),
      'GET /api/v1/candidates': () => json(200, { items: [item('c-2', 'Asha Rau')] }),
      'POST /api/v1/candidates/c-1/merge': () =>
        problem(
          409,
          'candidate_has_open_visit',
          'One of these candidates is checked in. Check them out before merging.',
        ),
    });
    renderApp('/candidates/c-1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Merge into another candidate' }));
    await user.type(screen.getByRole('searchbox', { name: /find the record to keep/i }), 'asha');
    await user.click(await screen.findByRole('button', { name: /Keep Asha Rau/ }));
    await user.type(screen.getByLabelText('Reason for the merge'), 'Same person');
    await user.click(screen.getByRole('button', { name: 'Merge candidates' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/checked in/i);
  });

  it('shows a merged record as read-only with a link to the one it was merged into', async () => {
    api({ 'GET /api/v1/candidates/c-1': () => json(200, view({ mergedInto: 'c-2' })) });
    renderApp('/candidates/c-1');
    const banner = await screen.findByRole('status');
    expect(banner.textContent).toMatch(/merged into another record/i);
    expect(
      within(banner)
        .getByRole('link', { name: /Open the record/ })
        .getAttribute('href'),
    ).toBe('/candidates/c-2');
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Merge into another candidate' })).toBeNull();
  });

  it('says so for an unknown candidate', async () => {
    api({
      'GET /api/v1/candidates/c-404': () =>
        problem(404, 'not_found', 'There is no such candidate.'),
    });
    renderApp('/candidates/c-404');
    expect((await screen.findByRole('alert')).textContent).toMatch(/no such candidate/i);
  });
});
