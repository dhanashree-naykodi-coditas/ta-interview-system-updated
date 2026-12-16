import { createContainer } from './composition.js';
import { runWorker, type WorkerTask } from './worker/loop.js';

// Worker process. Scheduled tasks are added to this list by the modules that own them: NOT now
// (overrun alerts and push delivery); PRIV adds retention.
const container = createContainer(process.env);
const { config, logger, uow, notifications, retention } = container;
if (!retention) {
  logger.warn(
    { event: 'retention.disabled' },
    'DATABASE_URL_RETENTION is not set: the daily retention run is off',
  );
}

const TASKS: readonly WorkerTask[] = [
  { name: 'notifications', run: ({ uow: unit }) => notifications.tick(unit) },
  {
    name: 'retention',
    run: async () => {
      if (!retention) return;
      const result = await retention.tick(new Date());
      if (result === 'ran') logger.info({ event: 'retention.ran' }, 'retention run finished');
    },
  },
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
