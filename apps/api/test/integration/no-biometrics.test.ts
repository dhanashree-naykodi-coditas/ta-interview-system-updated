import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// TC-CHK-06 (T-CHK-09, AC-FR-CHK-04-3): nothing in this system detects, analyses or matches faces.
// A photo is only a picture the TA looks at. This fails if a library or browser API for it appears.

const root = join(import.meta.dirname, '..', '..', '..', '..');

const FORBIDDEN_PACKAGES =
  /face|tensorflow|opencv|onnx|mediapipe|rekognition|vision|tfjs|brain\.js|jimp|sharp|canvas|pngjs|jpeg-js|exif|image-js|pixelmatch|tracking/i;
const FORBIDDEN_CODE =
  /FaceDetector|face-api|faceapi|detectFaces|getImageData|createImageBitmap|Rekognition|tf\.loadGraphModel/;

function packageFiles(): string[] {
  const found = [join(root, 'package.json')];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(root, group))) {
      const file = join(root, group, name, 'package.json');
      try {
        statSync(file);
        found.push(file);
      } catch {
        /* not a package */
      }
    }
  }
  return found;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('no biometric or image-analysis processing', () => {
  it('lists no face or image-analysis package in any dependency list', () => {
    const offenders: string[] = [];
    for (const file of packageFiles()) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as Record<
        string,
        Record<string, string> | undefined
      >;
      for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        for (const name of Object.keys(pkg[section] ?? {})) {
          if (FORBIDDEN_PACKAGES.test(name)) offenders.push(`${relative(root, file)}: ${name}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('uses no face-detection or pixel-reading API in application source', () => {
    const offenders: string[] = [];
    for (const dir of ['apps/api/src', 'apps/web/src', 'packages/contracts/src']) {
      for (const file of sourceFiles(join(root, dir))) {
        const text = readFileSync(file, 'utf8');
        const hit = FORBIDDEN_CODE.exec(text);
        if (hit) offenders.push(`${relative(root, file)}: ${hit[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('allows the browser to connect only to its own origin', () => {
    const app = readFileSync(join(root, 'apps/api/src/http/app.ts'), 'utf8');
    expect(app).toMatch(/'connect-src':\s*\["'self'"\]/);
  });
});
