import { spawnSync } from 'node:child_process';
import net from 'node:net';

/**
 * The CI pipeline as one script (T-PLAT-10, TC-PLAT-10/11/12). The CI host runs `npm run ci`; a
 * developer runs the same command locally, so there is one definition of "green". It stops at the
 * first failing step. Image build and the end-to-end suite are separate CI jobs because they need
 * Docker and browsers; this script is everything that needs only Node, Python and PostgreSQL.
 */

const STEPS = [
  ['Type check', 'typecheck'],
  ['Lint', 'lint'],
  ['Format check', 'format:check'],
  ['Module boundaries', 'deps:check'],
  ['Unit and integration tests', 'test'],
  ['Build', 'build'],
  ['Runtime dependency audit', 'audit:runtime'],
  ['Licence policy', 'licences'],
  ['Secret scan', 'secrets'],
  ['Documentation and traceability', 'docs:check'],
];

function databaseReachable() {
  const url = new URL(process.env.TEST_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:55432/postgres');
  return new Promise((resolve) => {
    const socket = net.connect({ host: url.hostname, port: Number(url.port || 5432) });
    socket.setTimeout(3000);
    socket.on('connect', () => (socket.destroy(), resolve(true)));
    socket.on('timeout', () => (socket.destroy(), resolve(false)));
    socket.on('error', () => resolve(false));
  });
}

if (!(await databaseReachable())) {
  console.error(
    'PostgreSQL is not reachable. Locally run `npm run db:up`; on a CI host start a postgres:17 service and set TEST_ADMIN_URL.',
  );
  process.exit(1);
}

const results = [];
for (const [label, script] of STEPS) {
  console.log(`\n=== ${label} (npm run ${script})`);
  const started = Date.now();
  const run = spawnSync(`npm run -s ${script}`, { stdio: 'inherit', shell: true });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ label, ok: run.status === 0, seconds });
  if (run.status !== 0) break;
}

console.log('\n=== Summary');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label} (${r.seconds}s)`);
const failed = results.find((r) => !r.ok);
if (failed) {
  console.error(`\nCI failed at: ${failed.label}`);
  process.exit(1);
}
console.log('\nCI passed');
