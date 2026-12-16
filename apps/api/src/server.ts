import { createContainer } from './composition.js';
import { createServerApp } from './http/server-app.js';

// API process. Each module's routes are registered in http/server-app.ts.
const container = createContainer(process.env);
const { config, logger } = container;

const app = await createServerApp(container);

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
