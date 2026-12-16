import type { Migration } from 'kysely/migration';
import * as platform from './0001_platform.js';
import * as audit from './0002_audit.js';
import * as setting from './0003_setting.js';
import * as auth from './0004_auth.js';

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
};
