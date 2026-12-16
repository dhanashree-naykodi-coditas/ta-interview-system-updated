import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

// TC-PLAT-01 (web half): the React app builds with the production bundler, and the output respects
// the strict content-security policy (no inline script or style).
describe('web build smoke test', () => {
  it('builds index.html and assets without inline scripts or styles', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ta-web-build-'));
    try {
      await build({
        root: fileURLToPath(new URL('..', import.meta.url)),
        logLevel: 'silent',
        build: { outDir, emptyOutDir: true },
      });
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      const assets = readdirSync(join(outDir, 'assets'));
      expect(assets.some((name) => name.endsWith('.js'))).toBe(true);
      expect(html).toMatch(/<script type="module"[^>]* src="\/assets\/[^"]+\.js"/);
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>\s*\S/);
      expect(html).not.toMatch(/<style[\s>]/);
      expect(html).not.toMatch(/\sstyle="/);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);
});
