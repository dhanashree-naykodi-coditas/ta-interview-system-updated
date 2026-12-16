import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module without type declarations
import { checkLicences } from './licence-check.mjs';

// TC-PLAT-12 companion (T-PLAT-10, ADR-0001 licence policy): no copyleft or unknown licence ships.

const policy = {
  allowed: ['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause'],
  exceptions: { 'web-push': ['MPL-2.0'], 'lightningcss-*': ['MPL-2.0'] },
};
const lock = (packages: Record<string, unknown>) => ({
  packages: { '': { name: 'root' }, ...packages },
});
const run = (packages: Record<string, unknown>) =>
  (checkLicences(lock(packages), policy) as { name: string; licence: string }[]).map((v) => v.name);

describe('checkLicences', () => {
  it('accepts allowed licences', () => {
    expect(
      run({ 'node_modules/a': { license: 'MIT' }, 'node_modules/b': { license: 'Apache-2.0' } }),
    ).toEqual([]);
  });

  it('rejects a licence that is not allowed', () => {
    expect(run({ 'node_modules/a': { license: 'GPL-3.0-only' } })).toEqual(['a']);
    expect(run({ 'node_modules/a': { license: 'AGPL-3.0-or-later' } })).toEqual(['a']);
  });

  it('rejects a package with no licence', () => {
    expect(run({ 'node_modules/a': {} })).toEqual(['a']);
  });

  it('accepts an OR expression when one side is allowed', () => {
    expect(run({ 'node_modules/a': { license: '(MIT OR GPL-3.0-only)' } })).toEqual([]);
  });

  it('requires every side of an AND expression to be allowed', () => {
    expect(run({ 'node_modules/a': { license: '(MIT AND GPL-3.0-only)' } })).toEqual(['a']);
    expect(run({ 'node_modules/a': { license: '(MIT AND ISC)' } })).toEqual([]);
  });

  it('allows an exception for a named package, including a name pattern', () => {
    expect(run({ 'node_modules/web-push': { license: 'MPL-2.0' } })).toEqual([]);
    expect(run({ 'node_modules/lightningcss-win32-x64-msvc': { license: 'MPL-2.0' } })).toEqual([]);
    expect(run({ 'node_modules/other': { license: 'MPL-2.0' } })).toEqual(['other']);
  });

  it('names nested packages by their own name', () => {
    expect(run({ 'node_modules/a/node_modules/@scope/b': { license: 'GPL-2.0-only' } })).toEqual([
      '@scope/b',
    ]);
  });

  it('ignores workspace links', () => {
    expect(
      run({ 'node_modules/@ta/api': { link: true, resolved: 'apps/api' }, 'apps/api': {} }),
    ).toEqual([]);
  });
});
