import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

// Bundles the API, the worker and the migrate command into dist/. Third-party packages stay
// external (installed in the image); the workspace package @ta/contracts is TypeScript source, so
// it is bundled in.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => !name.startsWith('@ta/'));

await build({
  entryPoints: {
    server: 'src/server.ts',
    worker: 'src/worker.ts',
    migrate: 'src/cli/migrate.ts',
    cli: 'src/cli/main.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  external,
  logLevel: 'info',
});
