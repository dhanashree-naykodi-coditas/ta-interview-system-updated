import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Interim secret scan (T-PLAT-10, TC-PLAT-12). It looks at every file git would commit (tracked or
 * new, not ignored) for credentials. It reports file, line and rule, never the value. A dedicated
 * scanner (gitleaks or similar, DEC-44) replaces or complements it once the CI host is chosen and the
 * history exists. A line carrying `secret-scan:allow` is a reviewed test value.
 */

const RULES = [
  { name: 'private-key', pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  {
    name: 'credentials-in-url',
    pattern:
      /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"]+:[^\s@/'"]{6,}@(?!(?:localhost|127\.0\.0\.1|\[::1\]|postgres)\b)[^\s/'"]+/i,
  },
  {
    // A quoted literal assigned to a secret-like name: password: "...", apiKey = '...'
    name: 'hard-coded-secret',
    pattern:
      /\b[\w.-]*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key)[\w.-]*["']?\s*[:=]\s*["'](?!\$\{|<)[^"'\s]{16,}["']/i,
  },
  {
    // An unquoted KEY=value line in an env file: VAPID_PRIVATE_KEY=...
    name: 'hard-coded-secret',
    pattern:
      /^\s*(?:export\s+)?[A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY)[A-Z0-9_]*=[^\s"'$<]{16,}\s*$/,
  },
];

// Files that legitimately hold the documented local-development values (docker-compose, the role
// bootstrap, .env.example) or fake values for tests. Production secrets never appear in any of them.
const ALLOWED_PATHS = [
  /^\.env\.example$/,
  /^docker-compose\.yml$/,
  /^db\/init\//,
  /^apps\/api\/test\//,
  /^tools\/.*\.test\.ts$/,
  /^docs\//,
  /^package-lock\.json$/,
];

export function isAllowedPath(path) {
  return ALLOWED_PATHS.some((pattern) => pattern.test(path.replaceAll('\\', '/')));
}

export function scanText(path, text) {
  const findings = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (line.includes('secret-scan:allow')) return;
    for (const rule of RULES) {
      if (rule.pattern.test(line)) findings.push({ path, line: index + 1, rule: rule.name });
    }
  });
  return findings;
}

function filesToScan() {
  const out = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return out.split('\0').filter(Boolean);
}

function main() {
  const findings = [];
  for (const path of filesToScan()) {
    if (isAllowedPath(path)) continue;
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\0')) continue; // binary
    findings.push(...scanText(path, text));
  }
  if (findings.length > 0) {
    console.error('Possible secrets found (values are not printed):');
    for (const f of findings) console.error(`  ${f.path}:${f.line}  ${f.rule}`);
    process.exit(1);
  }
  console.log('secret scan: no findings');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
