#!/usr/bin/env node
// Runs the tests a change affects. `ci / ci` runs it as its test command: on a PR, app-ci passes the kind of change as
// CHANGE_KIND and the changed paths, one per line, in the file CHANGED_FILES; a push to main is CHANGE_KIND=all and
// runs every part. Locally it compares the branch with origin/main, committed or not.
//
//   node scripts/affected-tests.mjs              # the parts this branch affects, then runs them
//   node scripts/affected-tests.mjs --dry-run    # only prints the parts and why
//   node scripts/affected-tests.mjs --all        # every part
//   node scripts/affected-tests.mjs --base <ref> # compare with another branch
//
// Each changed path goes to the first rule below that matches it. A path that matches no rule runs every part, so a
// new folder is tested until it has its rule. A product adds its own folders here (the file is `shared` in
// template-manifest.yaml).
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The scripts' own tests. A product has no template-only test (init-repo-setup deletes it), so only those present run.
const SCRIPT_TESTS = ['affected-tests', 'update-from-template', 'add-module', 'init-repo-setup', 'precheck', 'ports']
  .map((name) => `scripts/${name}.test.mjs`)
  .filter((file) => existsSync(new URL(`../${file}`, import.meta.url)));

// The parts, in the order they run, each with the commands it runs from the repository root.
export const PARTS = {
  // ports.json, the configuration and the docs agree, and no other port is fixed (docs/local-ports.md).
  ports: ['node --test scripts/ports.test.mjs'],
  // The build first: `dotnet test` compiles only the test projects and what they reference, so App.AppHost would go unbuilt.
  api: ['dotnet build src/App.slnx', 'dotnet test src/App.slnx'],
  // A sample module is added with the add-module script, built and tested, with Architecture.Tests (module boundaries
  // included), then every file is put back (docs/modules.md). It needs the migration tool, so it runs after the build.
  // Before it, the generated module files are current and two modules added in parallel merge without a conflict.
  addmodule: ['python3 scripts/generate-modules.py --check', 'bash scripts/generate-modules.test.sh', 'node scripts/add-module.mjs Sample --verify'],
  // The committed OpenAPI document and the apps' generated types are what the API builds today.
  contract: ['node scripts/api-contract.mjs --check'],
  admin: ['bash scripts/test-clients.sh admin'],
  // The dashboard's menu, pages and texts of the modules are generated from src/modules/*/module.ts: stale = a module missing.
  dashboard: ['python3 scripts/generate-modules.py --check', 'bash scripts/test-clients.sh dashboard'],
  smoke: ['bash scripts/smoke-test.sh'],
  scripts: [`node --test ${SCRIPT_TESTS.join(' ')}`],
};

// path pattern -> the parts it needs ([] = none, 'all' = every part). `*` matches within one folder, `**` across folders.
// The template manifest check runs on every PR before this script (ci.yml), so the manifest and its check need no part.
export const RULES = [
  // The templates of init-repo-setup are Markdown, but its test reads them.
  ['scripts/init/**', ['scripts']],
  // Documentation: app-ci lints it, and a PR of only these runs no test at all.
  ['**/*.md', []],
  ['docs/**', []],
  ['.claude/**', []],
  ['.agents/**', []],
  ['LICENSE', []],
  ['.markdownlint-cli2.jsonc', []],
  // Checked by app-ci itself, by their own workflow or by the manifest check, not by a test.
  ['.trivyignore', []],
  ['.audit-accepted', []],
  ['renovate.json', []],
  ['platform.yaml', []],
  ['platform.schema.json', []],
  ['.dockerignore', []],
  ['.vscode/**', ['ports']],
  ['ports.json', ['ports']],
  ['scripts/ports.mjs', ['ports', 'scripts']],
  ['scripts/ports.test.mjs', ['ports']],
  ['docker-compose.yml', ['ports']],
  ['.env.example', ['ports']],
  ['.github/CODEOWNERS', []],
  ['.github/workflows/deploy.yml', []],
  ['.github/workflows/release.yml', []],
  ['.github/workflows/audit.yml', []],
  ['.github/workflows/template-release.yml', []],
  ['template-manifest.yaml', []],
  ['scripts/check-template-manifest.ps1', []],
  ['scripts/init-repo-setup.ps1', ['scripts']],
  ['scripts/init-repo-setup.test.mjs', ['scripts']],
  // What decides the tests themselves runs everything.
  ['scripts/affected-tests.mjs', 'all'],
  ['scripts/precheck.mjs', ['scripts']],
  ['scripts/precheck.test.mjs', ['scripts']],
  ['scripts/affected-tests.test.mjs', ['scripts']],
  ['scripts/update-from-template.mjs', ['scripts']],
  ['scripts/update-from-template.test.mjs', ['scripts']],
  ['scripts/api-contract.mjs', ['contract']],
  ['.github/workflows/ci.yml', 'all'],
  // The API, its modules and the samples, their build settings and the SDK: the .NET tests, the smoke test, and
  // the contract the React apps are typed from.
  ['src/**', ['ports', 'api', 'addmodule', 'contract', 'smoke']],
  ['scripts/add-module.mjs', ['addmodule', 'scripts']],
  ['scripts/generate-modules.py', ['addmodule', 'dashboard']],
  ['scripts/generate-modules.test.sh', ['addmodule']],
  ['scripts/add-module.test.mjs', ['scripts']],
  ['global.json', ['api', 'contract', 'smoke']],
  ['nuget.config', ['api', 'contract', 'smoke']],
  ['.config/**', ['api', 'smoke']],
  ['.editorconfig', ['api']],
  ['coverage.runsettings', ['api']],
  ['scripts/smoke-test.sh', ['smoke']],
  // The contract: the document, each app's generated types, and the generator's version in each app.
  ['clients/openapi/**', ['contract']],
  ['clients/admin/src/api/generated/**', ['contract', 'admin']],
  ['clients/dashboard/src/api/generated/**', ['contract', 'dashboard']],
  ['clients/admin/package*.json', ['ports', 'contract', 'admin']],
  ['clients/dashboard/package*.json', ['ports', 'contract', 'dashboard']],
  // Each React app on its own. Their Playwright tests mock the API, so an API change doesn't run them.
  ['clients/admin/**', ['ports', 'admin']],
  ['clients/dashboard/**', ['ports', 'dashboard']],
  ['scripts/test-clients.sh', ['admin', 'dashboard']],
];

const toRegex = (pattern) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '\u0000')
      .replace(/\*\*/g, '\u0001')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0000/g, '(?:.*/)?')
      .replace(/\u0001/g, '.*')}$`,
  );

const compiled = RULES.map(([pattern, parts]) => [pattern, toRegex(pattern), parts]);

/** The parts the changed paths need, in PARTS order, and for each part the first path that needs it. */
export function selectParts(paths) {
  const why = new Map();
  for (const path of paths) {
    const rule = compiled.find(([, regex]) => regex.test(path));
    const parts = rule ? rule[2] : 'all';
    for (const part of parts === 'all' ? Object.keys(PARTS) : parts) {
      if (!why.has(part)) why.set(part, rule ? `${path} (${rule[0]})` : `${path} (no rule)`);
    }
  }
  return Object.keys(PARTS)
    .filter((part) => why.has(part))
    .map((part) => ({ part, because: why.get(part) }));
}

function changedPaths(base) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const mergeBase = git('merge-base', base, 'HEAD')[0];
  // Committed since the branch left base, plus what is changed or new in the working tree.
  return [...new Set([...git('diff', '--name-only', mergeBase), ...git('ls-files', '--others', '--exclude-standard')])];
}

function main(argv) {
  const all = argv.includes('--all') || process.env.CHANGE_KIND === 'all';
  const dryRun = argv.includes('--dry-run');
  const baseAt = argv.indexOf('--base');
  let selected;
  if (all) {
    selected = Object.keys(PARTS).map((part) => ({ part, because: 'every part' }));
  } else {
    const paths = process.env.CHANGED_FILES
      ? readFileSync(process.env.CHANGED_FILES, 'utf8').split('\n').filter(Boolean)
      : changedPaths(baseAt >= 0 ? argv[baseAt + 1] : 'origin/main');
    selected = selectParts(paths);
  }

  if (selected.length === 0) console.log('affected-tests: no test covers what changed');
  for (const { part, because } of selected) console.log(`affected-tests: ${part}, for ${because}`);
  if (dryRun) return;
  for (const { part } of selected) {
    for (const command of PARTS[part]) {
      console.log(`affected-tests: ${command}`);
      execSync(command, { stdio: 'inherit' });
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
