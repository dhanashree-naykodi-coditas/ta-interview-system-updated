import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module without type declarations
import { isAllowedPath, scanText } from './secret-scan.mjs';

// TC-PLAT-12 (T-PLAT-10, NFR-SEC-03): the scanner finds credentials and ignores documented test values.

const find = (text: string, path = 'apps/api/src/example.ts') =>
  (scanText(path, text) as { rule: string; line: number }[]).map((f) => f.rule);

describe('scanText', () => {
  it('finds a private key block', () => {
    expect(find('-----BEGIN PRIVATE KEY-----\nabc')).toEqual(['private-key']);
    expect(find('-----BEGIN EC PRIVATE KEY-----')).toEqual(['private-key']);
  });

  it('finds an AWS access key id', () => {
    expect(find('const k = "AKIAIOSFODNN7EXAMPLQ";')).toEqual(['aws-access-key']);
  });

  it('finds a hard-coded password, secret, token or api key', () => {
    expect(find('const password = "Sup3rS3cretValue!";')).toEqual(['hard-coded-secret']);
    expect(find("apiKey: 'abcdef0123456789abcdef'")).toEqual(['hard-coded-secret']);
    expect(find('SESSION_SECRET="0123456789abcdefghij"')).toEqual(['hard-coded-secret']);
  });

  it('finds a database URL with an inline password to a real host', () => {
    expect(
      find('const url = "postgres://app:Pr0dPassw0rd@db.internal.example.com:5432/ta";'),
    ).toEqual(['credentials-in-url']);
  });

  it('finds a VAPID-length base64url private key assigned to a key variable', () => {
    expect(find('VAPID_PRIVATE_KEY=UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls')).toEqual([
      'hard-coded-secret',
    ]);
  });

  it('ignores an environment lookup, an empty value or a short placeholder', () => {
    expect(find('const password = process.env.DB_PASSWORD;')).toEqual([]);
    expect(find('password: ""')).toEqual([]);
    expect(find('password: "changeme"')).toEqual([]);
    expect(find('VAPID_PRIVATE_KEY=')).toEqual([]);
  });

  it('ignores a variable or property reference that happens to share a secret-like name', () => {
    expect(find("headers: { 'x-csrf-token': SESSION.csrfToken },")).toEqual([]);
    expect(find('const csrfToken = request.headers.authorizationHeaderValue;')).toEqual([]);
    expect(find('passwordHashingParameters = defaultArgon2ParametersForNode')).toEqual([]);
  });

  it('ignores a line marked as a reviewed test value', () => {
    expect(find('const password = "Sup3rS3cretValue!"; // secret-scan:allow test value')).toEqual(
      [],
    );
  });

  it('reports the line number', () => {
    const findings = scanText('a.ts', 'ok\nok\nconst password = "Sup3rS3cretValue!";') as {
      line: number;
    }[];
    expect(findings[0]?.line).toBe(3);
  });

  it('never prints the secret itself', () => {
    const findings = scanText('a.ts', 'const password = "Sup3rS3cretValue!";') as Record<
      string,
      unknown
    >[];
    expect(JSON.stringify(findings)).not.toContain('Sup3rS3cretValue');
  });
});

describe('isAllowedPath', () => {
  it('allows the documented local development values only where they belong', () => {
    expect(isAllowedPath('.env.example')).toBe(true);
    expect(isAllowedPath('docker-compose.yml')).toBe(true);
    expect(isAllowedPath('db/init/01-roles.sh')).toBe(true);
    expect(isAllowedPath('apps/api/test/support/db.ts')).toBe(true);
    expect(isAllowedPath('apps/api/src/platform/config.ts')).toBe(false);
    expect(isAllowedPath('.env')).toBe(false);
  });
});
