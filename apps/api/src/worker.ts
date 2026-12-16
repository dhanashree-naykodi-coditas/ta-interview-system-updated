import { createContainer } from './composition.js';
import { runWorker, type WorkerTask } from './worker/loop.js';

// Worker process. Scheduled tasks (overrun scan, notification delivery, retention) are added to
// this list by the modules that own them (TIME, NOT, PRIV).
const TASKS: readonly WorkerTask[] = [];

const container = createContainer(process.env);
const { config, logger, uow } = container;

const controller = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    logger.info({ event: 'worker.stopping', signal }, 'stopping');
    controller.abort();
  });
}

await runWorker({
  name: 'worker',
  uow,
  logger,
  tickMs: config.workerTickSeconds * 1000,
  tasks: TASKS,
  signal: controller.signal,
});
await container.shutdown();
