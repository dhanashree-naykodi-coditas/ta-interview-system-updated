// Public surface of VIS (docs/modules/VIS/design.md). VIS calls AUD, INT and CAND (types only for the
// candidate port); CHK, EXT, TIME, NOT and DASH reach it through this file, and it reaches EXT, CHK
// and NOT only through the two ports it defines.
export {
  ExtensionCountProviderPort,
  VisitLifecycleHandlerPort,
  VisitService,
  toVisitView,
  type CheckInOptions,
  type CheckInResult,
  type ExtensionCountProvider,
  type HistoryFilters,
  type VisitLifecycleHandler,
  type VisitServiceDeps,
} from './internal/visit-service.js';
export { csvCell, csvLine } from './internal/csv.js';
