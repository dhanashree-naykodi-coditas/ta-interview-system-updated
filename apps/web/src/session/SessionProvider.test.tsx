// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeApi,
  json,
  noContent,
  problem,
  sessionView,
} from '../../test/support/fake-api.js';
import { SessionProvider } from './SessionProvider.js';
import { useApi, useSession } from './context.js';

// T-AUTH-11 (FR-AUTH-03, EC-SEC-01, WCAG 2.2.1): the browser's side of the session: load it, sign
// in and out, notice that it ended, warn before it idles out, and never trust the local clock.

function Probe() {
  const s = useSession();
  const api = useApi();
  const q = useQuery({
    queryKey: ['demo'],
    queryFn: () => api.get('/api/v1/users'),
    retry: false,
    enabled: s.status === 'signed-in',
  });
  return (
    <div>
      <p data-testid="status">{s.status}</p>
      <p data-testid="user">{s.session?.user.displayName ?? '-'}</p>
      <p data-testid="expired">{String(s.expired)}</p>
      <p data-testid="warning">{String(s.idleWarning)}</p>
      <p data-testid="demo">{q.status}</p>
      <input aria-label="draft" />
      <button
        onClick={() =>
          void s
            .signIn('asha.rao', 'a long enough passphrase')
            .catch((e: Error) => screen.getByTestId('error').append(e.message))
        }
      >
        sign in
      </button>
      <button onClick={() => void s.signOut()}>sign out</button>
      <button onClick={() => void s.staySignedIn()}>stay</button>
      <button onClick={() => void api.get('/api/v1/users').catch(() => undefined)}>call</button>
      <p data-testid="error" />
    </div>
  );
}

function mount(props: { onUserChanged?: () => void; pollMs?: number } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <SessionProvider
        onUserChanged={props.onUserChanged ?? (() => undefined)}
        pollMs={props.pollMs ?? 30_000}
      >
        <Probe />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
const text = (id: string) => screen.getByTestId(id).textContent;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('loading the session', () => {
  it('shows signed-in with the user when the cookie is good', async () => {
    installFakeApi({ 'GET /api/v1/auth/session': () => json(200, sessionView()) });
    mount();
    expect(text('status')).toBe('loading');
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(text('status')).toBe('signed-in');
    expect(text('expired')).toBe('false');
  });

  it('shows signed-out on 401 without claiming that a session expired', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => problem(401, 'unauthenticated', 'Sign in to continue.'),
    });
    mount();
    await vi.waitFor(() => expect(text('status')).toBe('signed-out'));
    expect(text('expired')).toBe('false');
  });
});

describe('signing in and out', () => {
  it('signs in, remembers the CSRF token for later writes, and signs out with it', async () => {
    const api = installFakeApi({
      'GET /api/v1/auth/session': () => problem(401, 'unauthenticated', 'Sign in to continue.'),
      'POST /api/v1/auth/login': () => json(200, sessionView({ csrfToken: 'csrf-login' })),
      'POST /api/v1/auth/logout': () => noContent(),
    });
    mount();
    await vi.waitFor(() => expect(text('status')).toBe('signed-out'));
    await userEvent.click(screen.getByText('sign in'));
    await vi.waitFor(() => expect(text('status')).toBe('signed-in'));
    expect(api.callsTo('POST /api/v1/auth/login')[0]?.body).toEqual({
      username: 'asha.rao',
      password: 'a long enough passphrase',
    });
    await userEvent.click(screen.getByText('sign out'));
    await vi.waitFor(() => expect(text('status')).toBe('signed-out'));
    expect(api.callsTo('POST /api/v1/auth/logout')[0]?.headers.get('x-csrf-token')).toBe(
      'csrf-login',
    );
  });

  it('keeps the user signed out and passes the server message on when the credentials are wrong', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => problem(401, 'unauthenticated', 'Sign in to continue.'),
      'POST /api/v1/auth/login': () =>
        problem(401, 'invalid_credentials', 'The username or password is not correct.'),
    });
    mount();
    await vi.waitFor(() => expect(text('status')).toBe('signed-out'));
    await userEvent.click(screen.getByText('sign in'));
    await vi.waitFor(() => expect(text('error')).toBe('The username or password is not correct.'));
    expect(text('status')).toBe('signed-out');
  });

  it('forgets cached data on sign-out so the next user cannot see it', async () => {
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/users': () => json(200, [{ id: 'x', displayName: 'X' }]),
      'POST /api/v1/auth/logout': () => noContent(),
    });
    const { client } = mount();
    await vi.waitFor(() => expect(text('demo')).toBe('success'));
    expect(client.getQueryData(['demo'])).toBeDefined();
    await userEvent.click(screen.getByText('sign out'));
    await vi.waitFor(() => expect(text('status')).toBe('signed-out'));
    expect(client.getQueryData(['demo'])).toBeUndefined();
  });
});

describe('a session that ends while the page is open (EC-SEC-01)', () => {
  it('flags it as expired but keeps the page, and a sign-in clears the flag without remounting', async () => {
    let usersOk = true;
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/users': () =>
        usersOk ? json(200, []) : problem(401, 'unauthenticated', 'Sign in to continue.'),
      'POST /api/v1/auth/login': () => json(200, sessionView({ csrfToken: 'csrf-2' })),
    });
    mount();
    await screen.findByText('Asha Rao');
    const draft = screen.getByLabelText('draft') as HTMLInputElement;
    await userEvent.type(draft, 'half-typed note');
    usersOk = false;
    await userEvent.click(screen.getByText('call'));
    await vi.waitFor(() => expect(text('expired')).toBe('true'));
    expect(text('status')).toBe('signed-in'); // the page stays mounted
    expect((screen.getByLabelText('draft') as HTMLInputElement).value).toBe('half-typed note');
    usersOk = true;
    await userEvent.click(screen.getByText('sign in'));
    await vi.waitFor(() => expect(text('expired')).toBe('false'));
    expect(screen.getByLabelText('draft')).toBe(draft); // same element: nothing was remounted
    expect(draft.value).toBe('half-typed note');
  });

  it('reloads instead of keeping the page when a different person signs in over it', async () => {
    const changed = vi.fn();
    let first = true;
    installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/users': () => problem(401, 'unauthenticated', 'Sign in to continue.'),
      'POST /api/v1/auth/login': () => {
        first = false;
        return json(
          200,
          sessionView({
            user: { id: 'u-2', username: 'someone.else', displayName: 'Someone Else' },
          }),
        );
      },
    });
    mount({ onUserChanged: changed });
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByText('call'));
    await vi.waitFor(() => expect(text('expired')).toBe('true'));
    await userEvent.click(screen.getByText('sign in'));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(first).toBe(false);
  });
});

describe('idle warning (WCAG 2.2.1)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] }));

  const settle = async (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('warns when two minutes are left and goes away after "Stay signed in" extends the session', async () => {
    let idleEnds = Date.now() + 10 * 60_000;
    let userRequests = 0;
    const api = installFakeApi({
      'GET /api/v1/auth/session': (req) => {
        // The first request is the page load, which finds 10 minutes left. A later user request
        // (the "stay signed in" button) extends the session; polling never does.
        if (req.headers.get('x-background-poll') !== '1' && ++userRequests > 1)
          idleEnds = Date.now() + 60 * 60_000;
        return json(
          200,
          sessionView({
            serverTime: new Date().toISOString(),
            idleExpiresAt: new Date(idleEnds).toISOString(),
          }),
        );
      },
    });
    mount();
    await settle();
    expect(text('status')).toBe('signed-in');
    expect(text('warning')).toBe('false');
    await settle(7 * 60_000); // 3 minutes left
    expect(text('warning')).toBe('false');
    await settle(61_000); // under 2 minutes
    expect(text('warning')).toBe('true');
    await act(async () => void screen.getByText('stay').click());
    await settle();
    expect(text('warning')).toBe('false');
    const stay = api.callsTo('GET /api/v1/auth/session').at(-1);
    expect(stay?.headers.has('x-background-poll')).toBe(false); // it must count as activity
  });

  it('polls in the background and never lets the poll extend the session', async () => {
    const api = installFakeApi({ 'GET /api/v1/auth/session': () => json(200, sessionView()) });
    mount({ pollMs: 30_000 });
    await settle();
    await settle(95_000);
    const polls = api.callsTo('GET /api/v1/auth/session').slice(1);
    expect(polls.length).toBeGreaterThanOrEqual(3);
    for (const poll of polls) expect(poll.headers.get('x-background-poll')).toBe('1');
  });

  it('counts down on the server clock, not the local one', async () => {
    // The server's clock is an hour ahead of this machine's. A countdown on the local clock would
    // say an hour is left; the server says 90 seconds.
    const serverNow = Date.now() + 3_600_000;
    installFakeApi({
      'GET /api/v1/auth/session': () =>
        json(
          200,
          sessionView({
            serverTime: new Date(serverNow).toISOString(),
            idleExpiresAt: new Date(serverNow + 90_000).toISOString(),
          }),
        ),
    });
    mount();
    await settle();
    expect(text('warning')).toBe('true'); // 90 s left on the server, whatever this machine thinks
  });

  it('opens the expired state when the background check finds the session gone', async () => {
    let gone = false;
    installFakeApi({
      'GET /api/v1/auth/session': () =>
        gone ? problem(401, 'unauthenticated', 'Sign in to continue.') : json(200, sessionView()),
    });
    mount({ pollMs: 30_000 });
    await settle();
    gone = true;
    await settle(31_000);
    expect(text('expired')).toBe('true');
  });
});
