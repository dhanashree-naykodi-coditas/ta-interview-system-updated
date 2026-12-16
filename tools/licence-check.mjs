import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Licence policy check over package-lock.json (T-PLAT-10, NFR-SEC-03, ADR-0001). Every package must
 * carry an allowed licence; the few weak-copyleft packages are listed by name with the reason. Copyleft
 * (GPL, AGPL) or a missing licence fails the build.
 */

export const POLICY = {
  allowed: [
    'MIT',
    'ISC',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'Apache-2.0',
    '0BSD',
    'BlueOak-1.0.0',
    'CC0-1.0',
    'CC-BY-4.0',
    'Python-2.0',
    'Unlicense',
  ],
  // MPL-2.0 is file-level copyleft: fine to use unmodified. web-push ships in the product; the rest are dev tools.
  exceptions: {
    'web-push': ['MPL-2.0'],
    lightningcss: ['MPL-2.0'],
    'lightningcss-*': ['MPL-2.0'],
    'axe-core': ['MPL-2.0'],
    '@axe-core/playwright': ['MPL-2.0'],
  },
};

function nameOf(path) {
  const marker = 'node_modules/';
  const at = path.lastIndexOf(marker);
  return at === -1 ? path : path.slice(at + marker.length);
}

function matchesException(name, patterns) {
  return Object.keys(patterns).find((pattern) =>
    pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );
}

function expressionAllowed(expression, allowed) {
  const text = expression.replace(/[()]/g, ' ').trim();
  if (/\sOR\s/.test(text))
    return text.split(/\sOR\s/).some((part) => expressionAllowed(part, allowed));
  if (/\sAND\s/.test(text))
    return text.split(/\sAND\s/).every((part) => expressionAllowed(part, allowed));
  return allowed.includes(text.trim());
}

export function checkLicences(lock, policy = POLICY) {
  const violations = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === '' || entry.link || !path.includes('node_modules/')) continue;
    const name = nameOf(path);
    const licence = typeof entry.license === 'string' ? entry.license : undefined;
    if (licence && expressionAllowed(licence, policy.allowed)) continue;
    const exception = matchesException(name, policy.exceptions);
    if (exception && licence && expressionAllowed(licence, policy.exceptions[exception])) continue;
    violations.push({ name, licence: licence ?? '(none)' });
  }
  return violations;
}

function main() {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const violations = checkLicences(lock);
  if (violations.length > 0) {
    console.error('Packages outside the licence policy:');
    for (const v of violations) console.error(`  ${v.name}  ${v.licence}`);
    process.exit(1);
  }
  console.log(
    `licence check: ${Object.keys(lock.packages).length - 1} packages, all within policy`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
