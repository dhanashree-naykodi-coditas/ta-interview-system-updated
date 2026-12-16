import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cruise, type ICruiseOptions } from 'dependency-cruiser';
import { describe, expect, it } from 'vitest';

// TC-PLAT-02 (T-PLAT-02): the module boundary rules in .dependency-cruiser.cjs fail on a deliberate
// bad import and pass on a clean tree. Each fixture folder mirrors the real repository layout.

const require = createRequire(import.meta.url);
const config = require('../../../../.dependency-cruiser.cjs') as ICruiseOptions & {
  forbidden: unknown[];
};
const fixtures = fileURLToPath(new URL('../fixtures/boundaries/', import.meta.url));

async function violationsIn(name: string): Promise<string[]> {
  const root = `${fixtures}${name}`;
  const roots = ['apps', 'packages'].filter((dir) => existsSync(`${root}/${dir}`));
  const { output } = await cruise(roots, {
    ...config,
    baseDir: root,
    validate: true,
    ruleSet: { forbidden: config.forbidden as never },
    exclude: undefined,
    includeOnly: undefined,
  } as ICruiseOptions);
  if (typeof output === 'string') throw new Error('expected structured output');
  return output.summary.violations.map((v) => v.rule.name).sort();
}

describe('module boundary rules', () => {
  it('accepts a tree that follows the rules (calls to allowed modules only, index imports only)', async () => {
    expect(await violationsIn('good')).toEqual([]);
  });

  it.each([
    ['bad-calls-forbidden-module', 'module-calls-only-allowed-modules'],
    ['bad-same-wave-upward', 'module-calls-only-allowed-modules'],
    ['bad-internal-import', 'module-internals-are-private'],
    ['bad-internal-from-http', 'module-internals-are-private'],
    ['bad-non-index-file', 'module-entry-is-index-only'],
    ['bad-module-imports-http', 'no-import-of-entry-layers'],
    ['bad-platform-imports-module', 'platform-does-not-import-modules'],
    ['bad-web-imports-api', 'web-imports-only-contracts'],
    ['bad-contracts-imports-app', 'contracts-import-nothing-from-apps'],
    ['bad-circular', 'no-circular'],
    ['bad-production-imports-test', 'production-code-does-not-import-tests'],
  ])('rejects %s with rule %s', async (fixture, rule) => {
    expect(await violationsIn(fixture as string)).toContain(rule);
  });
});
