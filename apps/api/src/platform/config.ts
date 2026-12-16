import { z } from 'zod';

/**
 * Environment configuration shared by the API, the worker and the operator tool
 * (docs/modules/SET/design.md section 2). Missing or invalid values stop the process at start-up.
 * Error text names the variable and never its value, so a secret cannot leak through it.
 * SET adds the remaining variables (VAPID keys, photo keys and so on) when it is built.
 */

export class ConfigError extends Error {
  constructor(public readonly variables: readonly string[]) {
    super(`Invalid configuration. Fix these environment variables: ${variables.join(', ')}`);
    this.name = 'ConfigError';
  }
}

const integer = (min: number, max: number, fallback: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max))
    .default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: integer(1, 65535, 3000),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
  /** The retention role's connection. Unset: the daily retention run is off (a warning is logged). */
  DATABASE_URL_RETENTION: z
    .string()
    .regex(/^postgres(ql)?:\/\//)
    .optional(),
  APP_ORIGIN: z.url(),
  TRUST_PROXY: z.string().optional(),
  WEB_ROOT: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  WORKER_TICK_SECONDS: integer(5, 300, 10),
  DB_POOL_MAX: integer(1, 50, 10),
});

export interface PlatformConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  /** Secret: never log it. */
  readonly databaseUrl: string;
  /** Secret: never log it. Null when the retention job is not configured. */
  readonly retentionDatabaseUrl?: string | null | undefined;
  /** Scheme, host and port only. */
  readonly appOrigin: string;
  /** `false`, or the proxy addresses whose `X-Forwarded-*` headers are trusted. */
  readonly trustProxy: false | readonly string[];
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  readonly workerTickSeconds: number;
  readonly dbPoolMax: number;
  /** Directory of the built web app to serve from this origin, or null to serve the API only. */
  readonly webRoot: string | null;
}

export function loadPlatformConfig(env: Record<string, string | undefined>): PlatformConfig {
  const parsed = envSchema.safeParse(
    Object.fromEntries(
      Object.entries(env).filter(([, value]) => value !== undefined && value !== ''),
    ),
  );
  if (!parsed.success) {
    const names = new Set(
      parsed.error.issues.map((issue) => String(issue.path[0] ?? 'environment')),
    );
    throw new ConfigError([...names].sort());
  }
  const raw = parsed.data;
  const appOrigin = new URL(raw.APP_ORIGIN).origin;
  if (raw.NODE_ENV === 'production' && !appOrigin.startsWith('https://')) {
    throw new ConfigError(['APP_ORIGIN']);
  }
  const proxies = raw.TRUST_PROXY?.split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return {
    nodeEnv: raw.NODE_ENV,
    port: raw.PORT,
    databaseUrl: raw.DATABASE_URL,
    retentionDatabaseUrl: raw.DATABASE_URL_RETENTION ?? null,
    appOrigin,
    trustProxy: proxies && proxies.length > 0 ? proxies : false,
    logLevel: raw.LOG_LEVEL,
    workerTickSeconds: raw.WORKER_TICK_SECONDS,
    dbPoolMax: raw.DB_POOL_MAX,
    webRoot: raw.WEB_ROOT ?? null,
  };
}
