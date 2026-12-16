// @vitest-environment jsdom
import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../test/support/render-app.js';
import { installFakeApi, json, noContent, sessionView } from '../../test/support/fake-api.js';

// T-NOT-09: opening a notification (`?ack=<alertId>`) tells the server a person has seen the alert.
describe('acknowledging from a notification link', () => {
  it('posts the acknowledgement once, even after the page re-renders', async () => {
    const api = installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
      'GET /api/v1/push/public-key': () => json(200, { publicKey: null }),
      'GET /api/v1/push/subscriptions/mine': () => json(200, []),
      'GET /api/v1/alerts': () => json(200, []),
      'POST /api/v1/alerts/3b1f7a52-6c1e-4d0a-9e5b-0c2f8a7d4e11/acknowledge': () => noContent(),
    });
    renderApp('/notifications?ack=3b1f7a52-6c1e-4d0a-9e5b-0c2f8a7d4e11');
    await waitFor(() =>
      expect(
        api.calls.filter(
          (c) => c.path === '/api/v1/alerts/3b1f7a52-6c1e-4d0a-9e5b-0c2f8a7d4e11/acknowledge',
        ),
      ).toHaveLength(1),
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(
      api.callsTo('POST /api/v1/alerts/3b1f7a52-6c1e-4d0a-9e5b-0c2f8a7d4e11/acknowledge'),
    ).toHaveLength(1);
  });

  it('ignores a value that is not an alert id', async () => {
    const api = installFakeApi({
      'GET /api/v1/auth/session': () => json(200, sessionView()),
      'GET /api/v1/settings/public': () => json(200, { officeTimeZone: 'Asia/Kolkata' }),
      'GET /api/v1/push/public-key': () => json(200, { publicKey: null }),
      'GET /api/v1/push/subscriptions/mine': () => json(200, []),
      'GET /api/v1/alerts': () => json(200, []),
    });
    renderApp('/notifications?ack=../../etc');
    await new Promise((r) => setTimeout(r, 50));
    expect(api.calls.some((c) => c.path.includes('acknowledge'))).toBe(false);
  });
});
