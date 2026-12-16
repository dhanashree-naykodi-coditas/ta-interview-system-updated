import { createECDH, randomBytes } from 'node:crypto';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakePushService } from './fake-push-service.js';

const service = new FakePushService();
let base: string;
beforeAll(async () => {
  base = await service.start();
});
afterAll(async () => {
  await service.stop();
});

async function sendPush(path: string) {
  const vapid = generateVAPIDKeys();
  const browser = createECDH('prime256v1');
  browser.generateKeys();
  const details = await generateRequestDetails(
    {
      endpoint: `${base}${path}`,
      keys: {
        p256dh: browser.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    },
    JSON.stringify({ title: 'x' }),
    {
      vapidDetails: {
        subject: 'mailto:ops@example.test',
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
      },
      topic: 'alert-1',
    },
  );
  return fetch(details.endpoint, {
    method: details.method,
    headers: details.headers as Record<string, string>,
    body: details.body,
  });
}

describe('FakePushService', () => {
  it('records the request and accepts it with 201 by default', async () => {
    const res = await sendPush('/send/a');
    expect(res.status).toBe(201);
    const [seen] = service.requestsTo('/send/a');
    expect(seen?.headers['topic']).toBe('alert-1');
    expect(seen?.headers['content-encoding']).toBe('aes128gcm');
    expect(seen?.body.length).toBeGreaterThan(0);
  });

  it('answers with a chosen status for one endpoint, such as 410 for an expired subscription', async () => {
    service.respondWith('/send/gone', 410);
    expect((await sendPush('/send/gone')).status).toBe(410);
    expect((await sendPush('/send/other')).status).toBe(201);
  });

  it('can be told to fail everything, such as a 503 outage', async () => {
    service.defaultStatus = 503;
    try {
      expect((await sendPush('/send/b')).status).toBe(503);
    } finally {
      service.defaultStatus = 201;
    }
  });
});
