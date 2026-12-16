import type { Logger } from 'pino';
import { DbClock, type Clock } from './platform/clock.js';
import { loadPlatformConfig, type PlatformConfig } from './platform/config.js';
import { createDb, type Db } from './platform/db.js';
import { describeError } from './platform/errors.js';
import { EventBus } from './platform/events.js';
import { createLogger } from './platform/logging.js';
import { PortRegistry, type PortRequirement } from './platform/ports.js';
import { AuthService, UserLifecycleHandlerPort } from './modules/auth/index.js';
import { CandidateReferenceHandlerPort, CandidateService } from './modules/cand/index.js';
import { CheckInService, PhotoService, loadPhotoKeys } from './modules/chk/index.js';
import { DashboardService } from './modules/dash/index.js';
import { PrivacyService, RetentionService } from './modules/priv/index.js';
import { ExtensionService } from './modules/ext/index.js';
import { InterviewService, VisitStateReaderPort } from './modules/int/index.js';
import { NotificationService, loadPushConfig } from './modules/not/index.js';
import { SettingsService } from './modules/set/index.js';
import { TimeService } from './modules/time/index.js';
import {
  ExtensionCountProviderPort,
  VisitLifecycleHandlerPort,
  VisitService,
} from './modules/vis/index.js';
import { UnitOfWork } from './platform/unit-of-work.js';

/**
 * Ports that must have at least this many implementations before the process starts. Each module's
 * wiring adds its entries here when it is built (CandidateReferenceHandler: 2, VisitLifecycleHandler:
 * 2, VisitStateReader: 1, ExtensionCountProvider: 1, UserLifecycleHandler: 1; docs/spec-review.md
 * section 3). CandidateReferenceHandler (INT, VIS) and VisitStateReader (VIS) are wired now;
 * ExtensionCountProvider (EXT) and VisitLifecycleHandler (CHK; NOT adds the second) too.
 */
export const REQUIRED_PORTS: readonly PortRequirement[] = [
  { port: CandidateReferenceHandlerPort, minimum: 2 },
  { port: VisitStateReaderPort, minimum: 1 },
  { port: ExtensionCountProviderPort, minimum: 1 },
  { port: VisitLifecycleHandlerPort, minimum: 1 },
  { port: UserLifecycleHandlerPort, minimum: 1 },
];

export interface Container {
  readonly config: PlatformConfig;
  readonly logger: Logger;
  readonly db: Db;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly ports: PortRegistry;
  readonly uow: UnitOfWork;
  readonly settings: SettingsService;
  readonly auth: AuthService;
  readonly candidates: CandidateService;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
  readonly extensions: ExtensionService;
  readonly checkIns: CheckInService;
  readonly photos: PhotoService;
  readonly time: TimeService;
  readonly notifications: NotificationService;
  readonly dashboard: DashboardService;
  /** Null when `DATABASE_URL_RETENTION` is not set. */
  readonly retention: RetentionService | null;
  /** Null when `DATABASE_URL_RETENTION` is not set (erasure needs the retention role). */
  readonly privacy: PrivacyService | null;
  shutdown(): Promise<void>;
}

export interface ContainerOverrides {
  readonly clock?: Clock;
  readonly logDestination?: { write(chunk: string): void };
}

/**
 * The composition root: the one place that builds the object graph (ADR-0002). The API process, the
 * worker and the operator tool each call it, then add their own entry points. Modules register their
 * ports here as they are built; a missing implementation stops start-up rather than failing later.
 */
export function createContainer(
  env: Record<string, string | undefined>,
  overrides: ContainerOverrides = {},
): Container {
  const config = loadPlatformConfig(env);
  const logger = createLogger({
    level: config.logLevel,
    ...(overrides.logDestination ? { destination: overrides.logDestination } : {}),
  });
  const db = createDb(config.databaseUrl, config.dbPoolMax);
  const clock = overrides.clock ?? new DbClock();
  const bus = new EventBus((error, event) => {
    logger.error(
      { event: 'event.subscriber_failed', type: event.type, err: describeError(error) },
      'event subscriber failed',
    );
  });
  const ports = new PortRegistry();
  const uow = new UnitOfWork(db, clock, bus);
  const settings = new SettingsService(db);
  const auth = new AuthService({ db, uow, settings, ports });
  const candidates = new CandidateService({ db, ports });
  const interviews = new InterviewService({ db, ports, candidates });
  const visits = new VisitService({ db, ports, interviews });
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(CandidateReferenceHandlerPort, visits.candidateReferenceHandler());
  ports.register(VisitStateReaderPort, visits.stateReader());
  const extensions = new ExtensionService({ db, interviews, visits });
  ports.register(ExtensionCountProviderPort, extensions.countProvider());
  const checkIns = new CheckInService({ candidates, interviews, visits, settings });
  const photos = new PhotoService({ db, visits, settings, keys: loadPhotoKeys(env) });
  ports.register(VisitLifecycleHandlerPort, photos.lifecycleHandler());

  const time = new TimeService({ interviews, visits });
  const push = loadPushConfig(env);
  const notifications = new NotificationService({
    db,
    time,
    interviews,
    visits,
    candidates,
    auth,
    settings,
    sender: push.sender,
    policy: push.policy,
    publicKey: push.publicKey,
  });
  ports.register(UserLifecycleHandlerPort, notifications.lifecycleHandler());
  const retentionDb = config.retentionDatabaseUrl ? createDb(config.retentionDatabaseUrl, 3) : null;
  const retention = retentionDb
    ? new RetentionService({
        db,
        retentionDb,
        uow,
        settings,
        interviews,
        visits,
        extensions,
        notifications,
        candidates,
        photos,
        auth,
      })
    : null;
  const privacy = retentionDb
    ? new PrivacyService({
        db,
        retentionDb,
        uow,
        candidates,
        interviews,
        visits,
        extensions,
        photos,
      })
    : null;
  const dashboard = new DashboardService({
    db,
    interviews,
    candidates,
    visits,
    extensions,
    notifications,
    settings,
  });

  ports.assertComplete(REQUIRED_PORTS);

  return {
    config,
    logger,
    db,
    clock,
    bus,
    ports,
    uow,
    settings,
    auth,
    candidates,
    interviews,
    visits,
    extensions,
    checkIns,
    photos,
    time,
    notifications,
    dashboard,
    retention,
    privacy,
    shutdown: async () => {
      await Promise.all([db.destroy(), retentionDb?.destroy()]);
    },
  };
}
