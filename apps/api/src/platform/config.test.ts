import { describe, expect, it } from 'vitest';

// TC-SET-03 (T-SET-02, FR-SET-03, NFR-SEC-03): the environment is validated at start-up and an
// error names the variable, never its value.
import { ConfigError, loadPlatformConfig } from './config.js';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://ta_app:supersecretvalue@127.0.0.1:55432/ta_interview',
  APP_ORIGIN: 'http://localhost:3000',
};

describe('loadPlatformConfig (docs/modules/SET/design.md section 2)', () => {
  it('applies defaults for optional values', () => {
    const config = loadPlatformConfig(valid);
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('info');
    expect(config.workerTickSeconds).toBe(10);
    expect(config.dbPoolMax).toBe(10);
    expect(config.appOrigin).toBe('http://localhost:3000');
    expect(config.trustProxy).toBe(false);
  });

  it('serves no web files unless WEB_ROOT names a directory', () => {
    expect(loadPlatformConfig(valid).webRoot).toBeNull();
    expect(loadPlatformConfig({ ...valid, WEB_ROOT: '/app/apps/web/dist' }).webRoot).toBe(
      '/app/apps/web/dist',
    );
  });

  it('reads numbers and the proxy list from strings', () => {
    const config = loadPlatformConfig({
      ...valid,
      PORT: '8080',
      WORKER_TICK_SECONDS: '5',
      DB_POOL_MAX: '4',
      TRUST_PROXY: '10.0.0.1, 10.0.0.2',
    });
    expect([config.port, config.workerTickSeconds, config.dbPoolMax]).toEqual([8080, 5, 4]);
    expect(config.trustProxy).toEqual(['10.0.0.1', '10.0.0.2']);
  });

  it('refuses to start without a database URL, naming the variable', () => {
    const { DATABASE_URL: _omitted, ...rest } = valid;
    expect(() => loadPlatformConfig(rest)).toThrowError(ConfigError);
    expect(() => loadPlatformConfig(rest)).toThrowError(/DATABASE_URL/);
  });

  it('never echoes a rejected value, so secrets stay out of error output', () => {
    try {
      loadPlatformConfig({ ...valid, PORT: 'not-a-port-supersecretvalue', DB_POOL_MAX: '0' });
      throw new Error('expected a ConfigError');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toMatch(/PORT/);
      expect(message).toMatch(/DB_POOL_MAX/);
      expect(message).not.toMatch(/supersecretvalue/);
    }
  });

  it('requires an https APP_ORIGIN in production', () => {
    expect(() =>
      loadPlatformConfig({ ...valid, NODE_ENV: 'production', APP_ORIGIN: 'http://example.test' }),
    ).toThrowError(/APP_ORIGIN/);
    expect(
      loadPlatformConfig({
        ...valid,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://ta.example.test',
      }).appOrigin,
    ).toBe('https://ta.example.test');
  });

  it('keeps only the origin of APP_ORIGIN', () => {
    expect(
      loadPlatformConfig({ ...valid, APP_ORIGIN: 'http://localhost:3000/some/path' }).appOrigin,
    ).toBe('http://localhost:3000');
  });
});
