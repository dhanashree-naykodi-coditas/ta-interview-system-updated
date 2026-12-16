import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// TC-AUTH-18 (T-AUTH-09, FR-AUTH-07): the operator tool is reachable only by someone who already
// holds the database URL. It must never open a port or pull in the web server.

const FILES = ['main.ts', 'operator.ts'].map((name) =>
  fileURLToPath(new URL(`./${name}`, import.meta.url)),
);
const FORBIDDEN = [
  /from ['"]fastify['"]/,
  /from ['"]node:(http|https|http2|net|dgram|tls)['"]/,
  /from ['"][^'"]*\/http\//,
  /\.listen\s*\(/,
];

describe('the operator tool opens no network listener', () => {
  it.each(FILES)('%s imports no server and calls no listen()', (file) => {
    const source = readFileSync(file, 'utf8');
    for (const pattern of FORBIDDEN) expect(source, String(pattern)).not.toMatch(pattern);
  });

  it('needs the database URL to start', () => {
    const main = readFileSync(FILES[0] ?? '', 'utf8');
    expect(main).toContain('createContainer(process.env)'); // which fails fast without DATABASE_URL
  });
});
