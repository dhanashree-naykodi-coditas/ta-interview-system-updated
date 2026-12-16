// Public surface of AUD (docs/modules/AUD/design.md section 2). AUD calls no other module; every
// module calls `record`.
export {
  purgeOlderThan,
  record,
  scrubPersonalValues,
  searchAudit,
  type AuditActor,
  type AuditContext,
  type AuditEvent,
} from './internal/audit.js';
