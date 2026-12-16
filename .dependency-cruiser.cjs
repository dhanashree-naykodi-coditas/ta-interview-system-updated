/**
 * Module boundary rules (ADR-0002, docs/architecture.md section 3, docs/spec-review.md section 3).
 * Run by `npm run deps:check` and by CI; a violation fails the build.
 *
 * Paths are relative to the repository root. The tests in apps/api/test/boundaries run these same
 * rules against fixture trees that mirror this layout.
 */

// Which modules each module may call, through the other module's index.ts only. Everything not
// listed is forbidden. Upward needs go through ports (interfaces defined by the lower module and
// implemented by the higher one, wired in the composition root), never through imports.
const ALLOWED_CALLS = {
  aud: [],
  set: ['aud'],
  auth: ['aud', 'set'],
  cand: ['aud', 'set', 'auth'],
  int: ['cand', 'auth', 'aud', 'set'],
  vis: ['int', 'cand', 'auth', 'aud', 'set'],
  chk: ['cand', 'int', 'vis', 'set', 'auth', 'aud'],
  ext: ['int', 'vis', 'set', 'auth', 'aud'],
  time: ['int', 'vis', 'set'],
  not: ['time', 'int', 'vis', 'cand', 'auth', 'set', 'aud'],
  dash: ['int', 'cand', 'vis', 'ext', 'time', 'not', 'set', 'auth'],
  priv: ['chk', 'int', 'ext', 'not', 'vis', 'cand', 'aud', 'auth', 'set'],
};

const ALL_MODULES = Object.keys(ALLOWED_CALLS);

const callRules = ALL_MODULES.map((module) => {
  const forbidden = ALL_MODULES.filter((m) => m !== module && !ALLOWED_CALLS[module].includes(m));
  return {
    name: 'module-calls-only-allowed-modules',
    comment: `Module ${module} may call only: ${ALLOWED_CALLS[module].join(', ') || 'no other module'}.`,
    severity: 'error',
    from: { path: `^apps/api/src/modules/${module}/` },
    to: forbidden.length
      ? { path: `^apps/api/src/modules/(${forbidden.join('|')})/` }
      : { path: '^$never$' },
  };
}).filter((rule) => rule.to.path !== '^$never$');

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    ...callRules,
    {
      name: 'module-internals-are-private',
      comment: 'Files in modules/X/internal/ are used only inside module X.',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: { path: '^apps/api/src/modules/([^/]+)/internal/', pathNot: '^apps/api/src/modules/$1/' },
    },
    {
      name: 'module-internals-are-private',
      comment:
        'Code outside the modules (http, worker, cli, platform) must not reach into internal/.',
      severity: 'error',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/modules/' },
      to: { path: '^apps/api/src/modules/[^/]+/internal/' },
    },
    {
      name: 'module-entry-is-index-only',
      comment: 'A module is imported only through its index.ts.',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+)/(?!index\\.[jt]sx?$|internal/)',
        pathNot: '^apps/api/src/modules/$1/',
      },
    },
    {
      name: 'module-entry-is-index-only',
      comment: 'A module is imported only through its index.ts.',
      severity: 'error',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/modules/' },
      to: { path: '^apps/api/src/modules/[^/]+/(?!index\\.[jt]sx?$|internal/)' },
    },
    {
      name: 'no-import-of-entry-layers',
      comment: 'http, worker and cli call the modules; modules and the platform never import them.',
      severity: 'error',
      from: { path: '^apps/api/src/(modules|platform)/' },
      to: { path: '^apps/api/src/(http|worker|cli)/' },
    },
    {
      name: 'platform-does-not-import-modules',
      comment:
        'The platform is below the modules. Modules register ports; the platform never imports them.',
      severity: 'error',
      from: { path: '^apps/api/src/platform/' },
      to: { path: '^apps/api/src/modules/' },
    },
    {
      name: 'web-imports-only-contracts',
      comment: 'The browser app shares code with the API only through packages/contracts.',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'api-does-not-import-web',
      comment: 'The API never imports the browser app.',
      severity: 'error',
      from: { path: '^apps/api/' },
      to: { path: '^apps/web/' },
    },
    {
      name: 'contracts-import-nothing-from-apps',
      comment: 'packages/contracts is the base layer shared by api and web.',
      severity: 'error',
      from: { path: '^packages/contracts/' },
      to: { path: '^apps/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular imports hide the real dependency order.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'production-code-does-not-import-tests',
      severity: 'error',
      comment: 'Test files and test support are never imported by production code.',
      from: { path: '^(apps|packages)/[^/]+/src/', pathNot: '\\.test\\.[jt]sx?$' },
      to: { path: '(\\.test\\.[jt]sx?$|/test/)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|coverage|test/fixtures)/' },
    tsPreCompilationDeps: true,
    tsConfig: undefined,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    includeOnly: '^(apps|packages)/',
  },
};
