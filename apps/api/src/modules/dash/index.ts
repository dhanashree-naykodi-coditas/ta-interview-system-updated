// Public surface of DASH (docs/modules/DASH/design.md). DASH owns no table and changes nothing; it
// composes the public reads of INT, CAND, VIS, EXT, NOT, TIME and SET.
export { DashboardService, type DashboardServiceDeps } from './internal/dashboard-service.js';
