import { createContainer } from './composition.js';
import { runWorker, type WorkerTask } from './worker/loop.js';

// Worker process. Scheduled tasks are added to this list by the modules that own them: NOT now
// (overrun alerts and push delivery); PRIV adds retention.
const container = createContainer(process.env);
const { config, logger, uow, notifications } = container;

const TASKS: readonly WorkerTask[] = [
  { name: 'notifications', run: ({ uow: unit }) => notifications.tick(unit) },
];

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
