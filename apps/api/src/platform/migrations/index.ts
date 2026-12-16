import type { Migration } from 'kysely/migration';
import * as platform from './0001_platform.js';

/**
 * Every migration, in order. A module adds its own migration here when it is built. Names sort
 * lexically, so the four-digit prefix is the order. The set is in code (not read from disk) so the
 * bundled production build needs no migration files.
 */
export const migrations: Record<string, Migration> = {
  '0001_platform': platform,
};
