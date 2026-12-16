// Public surface of PRIV (docs/modules/PRIV/design.md): the daily retention run. It deletes nothing
// itself; each owning module removes its own rows through the retention connection.
export {
  RetentionService,
  type RetentionResult,
  type RetentionServiceDeps,
  type TickResult,
} from './internal/retention-service.js';
export {
  PrivacyService,
  type AccessExport,
  type ErasureSummary,
  type OperatorRef,
  type PrivacyServiceDeps,
} from './internal/privacy-service.js';
export { registerPrivacyCommands } from './internal/commands.js';
