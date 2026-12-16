// Public surface of PRIV (docs/modules/PRIV/design.md): the daily retention run. It deletes nothing
// itself; each owning module removes its own rows through the retention connection.
export {
  RetentionService,
  type RetentionResult,
  type RetentionServiceDeps,
  type TickResult,
} from './internal/retention-service.js';
