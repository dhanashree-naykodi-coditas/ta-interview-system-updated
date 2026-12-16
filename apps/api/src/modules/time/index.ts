// Public surface of TIME (docs/modules/TIME/design.md). TIME reads INT and VIS and decides nothing
// about delivery; NOT turns what it finds into alerts.
export { TimeService, type OverrunDue, type TimeServiceDeps } from './internal/time-service.js';
export { isDueForAlert, minutesOver, overrunOf, type OverrunFacts } from './internal/time-rules.js';
