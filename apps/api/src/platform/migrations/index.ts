import type { Migration } from 'kysely/migration';
import * as platform from './0001_platform.js';
import * as audit from './0002_audit.js';
import * as setting from './0003_setting.js';
import * as auth from './0004_auth.js';
import * as candidate from './0005_candidate.js';
import * as interview from './0006_interview.js';
import * as visit from './0007_visit.js';
import * as extension from './0008_extension.js';
import * as photo from './0009_photo.js';
import * as notification from './0010_notification.js';
import * as retention from './0011_retention.js';
import * as retentionGrants from './0012_retention_candidate_grants.js';

/**
 * Every migration, in order. A module adds its own migration here when it is built. Names sort
 * lexically, so the four-digit prefix is the order. The set is in code (not read from disk) so the
 * bundled production build needs no migration files.
 */
export const migrations: Record<string, Migration> = {
  '0001_platform': platform,
  '0002_audit': audit,
  '0003_setting': setting,
  '0004_auth': auth,
  '0005_candidate': candidate,
  '0006_interview': interview,
  '0007_visit': visit,
  '0008_extension': extension,
  '0009_photo': photo,
  '0010_notification': notification,
  '0011_retention': retention,
  '0012_retention_candidate_grants': retentionGrants,
};
