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

// TC-CHK-01, 02, 04, 05, 09, 13, 14, 16 (T-CHK-07, 08, 10): the check-in screen, its dialog, the
// early-arrival warning and the optional photo.

vi.mock('../components/capture-frame.js', () => ({
  captureFrame: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
}));

afterEach(() => vi.unstubAllGlobals());

const item = (over: Record<string, unknown> = {}) => ({
  id: 'i-1',
  start: '2027-03-10T04:30:00.000Z',
  end: '2027-03-10T05:15:00.000Z',
  interviewerName: 'Dev Patel',
  state: 'expected',
  selectable: true,
  unavailable: null,
  since: null,
  suggested: true,
  ...over,
});
const row = (interviews: unknown[], over: Record<string, unknown> = {}) => ({
  candidate: { id: 'c-1', name: 'Meera Nair', emailMasked: 'm•••@example.test', phoneMasked: null },
  informationOnly: false,
  interviews,
  ...over,
});
const visit = {
  id: 'v-1',
  interviewId: 'i-1',
  candidateId: 'c-1',
  checkedInAt: '2027-03-10T04:28:00.000Z',
  noticeShown: false,
  earlyConfirmed: false,
  lateMinutes: 0,
};

function api(extra: Record<string, Parameters<typeof installFakeApi>[0][string]> = {}) {
  return installFakeApi({
    'GET /api/v1/auth/session': () => json(200, sessionView()),
    'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
    'GET /api/v1/check-in/expected': () => json(200, []),
    'GET /api/v1/check-in/search': () => json(200, { date: '2027-03-10', rows: [row([item()])] }),
    ...extra,
  });
}

const search = async (user: ReturnType<typeof userEvent.setup>, text = 'Meera') => {
  await user.type(await screen.findByRole('searchbox', { name: /find a candidate/i }), text);
};

describe('searching and checking in', () => {
  it('finds a candidate, highlights the nearest interview without choosing it, and checks in without a photo', async () => {
    const fake = api({
      'POST /api/v1/interviews/i-1/check-in': () => json(201, { visit, alreadyCheckedIn: false }),
    });
    const { container } = renderApp('/check-in');
    const user = userEvent.setup();
    await search(user);
    const button = await screen.findByRole('button', { name: 'Check in Meera Nair' });
    expect(screen.getByText(/Dev Patel/)).toBeTruthy();
    expect(screen.getByText(/suggested/i)).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/check-in')).toHaveLength(0);
    await expectNoAxeViolations(container);

    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: /check in meera nair/i });
    expect(within(dialog).getByText(/Dev Patel/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: /^check in$/i }));
    expect(await screen.findByText(/Meera Nair is checked in/i)).toBeTruthy();
    const post = fake.callsTo('POST /api/v1/interviews/i-1/check-in')[0]!;
    expect(post.headers.get('idempotency-key')).toBeTruthy();
    expect(post.body).toEqual({});
    expect(fake.callsTo('PUT /api/v1/visits/v-1/photo')).toHaveLength(0);
  });

  it('shows why an interview cannot be chosen and offers no button for it', async () => {
    api({
      'GET /api/v1/check-in/search': () =>
        json(200, {
          date: '2027-03-10',
          rows: [
            row([
              item({ id: 'i-a', selectable: false, unavailable: 'cancelled', suggested: false }),
              item({
                id: 'i-b',
                state: 'in',
                selectable: false,
                unavailable: 'in',
                since: '2027-03-10T04:35:00.000Z',
                suggested: false,
              }),
            ]),
            row(
              [item({ id: 'i-c', selectable: false, unavailable: 'not_today', suggested: false })],
              {
                candidate: { id: 'c-2', name: 'Anil Rao', emailMasked: null, phoneMasked: null },
                informationOnly: true,
              },
            ),
          ],
        }),
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await search(user, 'ra');
    expect(await screen.findByText(/Cancelled/)).toBeTruthy();
    expect(screen.getByText(/Already IN since/i)).toBeTruthy();
    expect(screen.getByText(/not scheduled today/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /check in/i })).toBeNull();
  });

  it('asks to confirm an early arrival and sends the confirmation with the same key', async () => {
    let first = true;
    const fake = api({
      'POST /api/v1/interviews/i-1/check-in': () => {
        if (first) {
          first = false;
          return problem(409, 'confirmation_required', 'This candidate is 90 minutes early.', {
            warnings: [{ code: 'early_check_in', minutesEarly: 90 }],
          });
        }
        return json(201, { visit: { ...visit, earlyConfirmed: true }, alreadyCheckedIn: false });
      },
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await search(user);
    await user.click(await screen.findByRole('button', { name: 'Check in Meera Nair' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^check in$/i }));
    expect(await within(dialog).findByText(/90 minutes early/i)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: /check in anyway/i }));
    expect(await screen.findByText(/Meera Nair is checked in/i)).toBeTruthy();
    const [one, two] = fake.callsTo('POST /api/v1/interviews/i-1/check-in');
    expect(two!.body).toEqual({ confirm: ['early_check_in'] });
    expect(two!.headers.get('idempotency-key')).toBe(one!.headers.get('idempotency-key'));
  });

  it('says it was already done when someone else checked the candidate in', async () => {
    api({
      'POST /api/v1/interviews/i-1/check-in': () => json(200, { visit, alreadyCheckedIn: true }),
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await search(user);
    await user.click(await screen.findByRole('button', { name: 'Check in Meera Nair' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^check in$/i }),
    );
    expect(await screen.findByText(/already checked in/i)).toBeTruthy();
  });

  it('keeps what was typed and offers Retry when the search fails', async () => {
    api({
      'GET /api/v1/check-in/search': () => problem(503, 'not_ready', 'The server is not ready.'),
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await search(user);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(
      (screen.getByRole('searchbox', { name: /find a candidate/i }) as HTMLInputElement).value,
    ).toBe('Meera');
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });

  it("lists today's Expected interviews before any search", async () => {
    api({
      'GET /api/v1/check-in/expected': () =>
        json(200, [
          {
            interviewId: 'i-9',
            candidate: { id: 'c-9', name: 'Kiran Bose', emailMasked: null, phoneMasked: null },
            interviewerName: 'Rina Das',
            start: '2027-03-10T06:00:00.000Z',
            end: '2027-03-10T06:45:00.000Z',
          },
        ]),
    });
    renderApp('/check-in');
    expect(await screen.findByText('Kiran Bose')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check in Kiran Bose' })).toBeTruthy();
  });
});

describe('the optional photo (TC-CHK-09, 14, 16)', () => {
  beforeEach(() => {
    const track = { stop: vi.fn(), addEventListener: vi.fn() };
    const getUserMedia = vi.fn(
      async () => ({ getTracks: () => [track] }) as unknown as MediaStream,
    );
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:p'), revokeObjectURL: vi.fn() }),
    );
    HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
  });

  async function capturePhoto(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: /take a photo/i }));
    await user.click(screen.getByRole('checkbox', { name: /notice/i }));
    await user.click(screen.getByRole('button', { name: /start camera/i }));
    await user.click(await screen.findByRole('button', { name: /^capture/i }));
    await screen.findByRole('img', { name: /captured photo/i });
  }

  it('does not touch the camera until the photo step is opened, ticked and started', async () => {
    api();
    renderApp('/check-in');
    await screen.findByRole('searchbox', { name: /find a candidate/i });
    expect(
      (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls,
    ).toHaveLength(0);
  });

  it('checks in first, then uploads the photo, sending the notice tick with the check-in', async () => {
    const fake = api({
      'POST /api/v1/interviews/i-1/check-in': () =>
        json(201, { visit: { ...visit, noticeShown: true }, alreadyCheckedIn: false }),
      'PUT /api/v1/visits/v-1/photo': () => noContent(),
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await capturePhoto(user);
    await search(user);
    await user.click(await screen.findByRole('button', { name: 'Check in Meera Nair' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^check in$/i }),
    );
    expect(await screen.findByText(/Meera Nair is checked in/i)).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/check-in')[0]!.body).toEqual({
      noticeShown: true,
    });
    await waitFor(() => expect(fake.callsTo('PUT /api/v1/visits/v-1/photo')).toHaveLength(1));
    expect(fake.callsTo('PUT /api/v1/visits/v-1/photo')[0]!.headers.get('content-type')).toBe(
      'image/jpeg',
    );
    const order = fake.calls.map((c) => `${c.method} ${c.path}`);
    expect(order.indexOf('PUT /api/v1/visits/v-1/photo')).toBeGreaterThan(
      order.indexOf('POST /api/v1/interviews/i-1/check-in'),
    );
  });

  it('keeps the check-in when the photo upload fails, with Retry and Skip', async () => {
    let attempts = 0;
    const fake = api({
      'POST /api/v1/interviews/i-1/check-in': () =>
        json(201, { visit: { ...visit, noticeShown: true }, alreadyCheckedIn: false }),
      'PUT /api/v1/visits/v-1/photo': () => {
        attempts += 1;
        return attempts < 3
          ? problem(503, 'not_ready', 'Photos are not set up on this server.')
          : noContent();
      },
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await capturePhoto(user);
    await search(user);
    await user.click(await screen.findByRole('button', { name: 'Check in Meera Nair' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^check in$/i }),
    );
    expect(await screen.findByText(/checked in\. the photo could not be saved/i)).toBeTruthy();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/check-in')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: /retry photo/i }));
    await waitFor(() => expect(attempts).toBeGreaterThanOrEqual(3));
    expect(await screen.findByText(/photo saved/i)).toBeTruthy();
  });

  it('skips the photo without undoing the check-in', async () => {
    const fake = api({
      'POST /api/v1/interviews/i-1/check-in': () =>
        json(201, { visit: { ...visit, noticeShown: true }, alreadyCheckedIn: false }),
      'PUT /api/v1/visits/v-1/photo': () => problem(503, 'not_ready', 'x'),
    });
    renderApp('/check-in');
    const user = userEvent.setup();
    await capturePhoto(user);
    await search(user);
    await user.click(await screen.findByRole('button', { name: 'Check in Meera Nair' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^check in$/i }),
    );
    await user.click(await screen.findByRole('button', { name: /skip photo/i }));
    expect(screen.getByText(/Meera Nair is checked in/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /retry photo/i })).toBeNull();
    expect(fake.callsTo('POST /api/v1/interviews/i-1/check-in')).toHaveLength(1);
  });
});
