import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for a browser vendor's push service (docs/testing-strategy.md): records every Web Push
 * request and answers with a status the test chooses, so delivery, retry and "subscription gone"
 * (404/410) paths run without the internet. Subscriptions point their endpoint at `baseUrl`.
 */
export interface RecordedPush {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

export class FakePushService {
  private server: Server | undefined;
  private readonly statuses = new Map<string, number>();
  readonly requests: RecordedPush[] = [];
  defaultStatus = 201;

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const path = req.url ?? '/';
        this.requests.push({ path, headers: req.headers, body: Buffer.concat(chunks) });
        res.statusCode = this.statuses.get(path) ?? this.defaultStatus;
        res.end();
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    return this.baseUrl;
  }

  get baseUrl(): string {
    const address = this.server?.address() as AddressInfo | null | undefined;
    if (!address) throw new Error('FakePushService is not started');
    return `http://127.0.0.1:${address.port}`;
  }

  /** Makes one endpoint path answer with `status` (for example 410 for an expired subscription). */
  respondWith(path: string, status: number): void {
    this.statuses.set(path, status);
  }

  requestsTo(path: string): RecordedPush[] {
    return this.requests.filter((r) => r.path === path);
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
