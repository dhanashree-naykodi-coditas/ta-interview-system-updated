// Public surface of NOT (docs/modules/NOT/design.md). NOT reads TIME, INT, VIS, CAND, AUTH and SET
// through their public functions, owns the three notification tables, and is the only module that
// talks to push services.
export {
  NotificationService,
  type NotificationServiceDeps,
  type OpenAlertView,
  type SubscriptionView,
  type TestResult,
} from './internal/notification-service.js';
export {
  WebPushSender,
  topicFor,
  type PushMessage,
  type PushOutcome,
  type PushSender,
  type PushTarget,
  type SendOptions,
} from './internal/push-sender.js';
export {
  endpointAllowed,
  DEFAULT_PUSH_HOSTS,
  type EndpointPolicy,
} from './internal/endpoint-policy.js';
export { loadPushConfig, type PushConfig } from './internal/push-config.js';
export { registerPushCommands } from './internal/commands.js';
