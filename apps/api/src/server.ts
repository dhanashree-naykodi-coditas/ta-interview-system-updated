import { createContainer } from './composition.js';
import { buildApp } from './http/app.js';
import { registerHealthRoutes } from './http/health.js';

// API process. Routes are added here as modules are built; until AUTH exists nothing can sign in,
// so every protected route answers 401 and only /healthz and /readyz are reachable.
const container = createContainer(process.env);
const { config, logger, db } = container;

const app = await buildApp({ config, logger, authenticate: async () => null });
registerHealthRoutes(app, { db, logger });

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ event: 'server.stopping', signal }, 'stopping');
  try {
    await app.close();
    await container.shutdown();
  } finally {
    process.exit(0);
  }
}
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));

await app.listen({ port: config.port, host: '0.0.0.0' });
logger.info({ event: 'server.started', port: config.port }, 'listening');
