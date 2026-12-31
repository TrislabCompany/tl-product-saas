// Checks of init-repo-setup: what it removes with a framework module (every file it lists exists, and no file outside
// the tags and the list mentions the module), and a run on a throw-away copy (it is template-only and deletes itself).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { checkPorts } from './ports.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = readFileSync(resolve(root, 'scripts/init-repo-setup.ps1'), 'utf8').replace(/\r\n/g, '\n');
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'src', 'clients', 'scripts'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean);

/** The paths init-repo-setup deletes with a module, from its `$sampleFiles` entry (`  Name = @(` up to the closing `)`). */
function ownedPaths(module) {
  const lines = script.split('\n');
  const start = lines.indexOf(`  ${module} = @(`);
  assert.ok(start >= 0, `$sampleFiles has no entry for ${module}`);
  const end = lines.findIndex((l, i) => i >= start && l.trimEnd().endsWith(')'));
  return [...lines.slice(start + 1, end + 1).join('\n').matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** A file's lines outside every `[module:<name>]` line and `[module:<name>:begin]`..`:end` block. */
function untaggedLines(text, module) {
  const out = [];
  let inside = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.includes(`[module:${module}:begin]`)) inside = true;
    else if (line.includes(`[module:${module}:end]`)) inside = false;
    else if (!inside && !line.includes(`[module:${module}]`)) out.push(line);
  }
  return out;
}

test('InvoiceDocuments needs Parties, because a customer is a profile on a party', () => {
  assert.match(script, /InvoiceDocuments = @\{ Kind = 'framework'; Requires = @\('Parties'\) \}/);
});

test('every path init-repo-setup removes with InvoiceDocuments exists', () => {
  const paths = ownedPaths('InvoiceDocuments');
  assert.ok(paths.length > 0);
  for (const p of paths) assert.ok(existsSync(resolve(root, p)), `${p} is listed for InvoiceDocuments but does not exist`);
});

test('InvoiceDocuments appears only in tagged lines, its own files and the files edited by name', () => {
  const owned = ownedPaths('InvoiceDocuments');
  // Edited by name or not shipped to a product: the script, its test, the scripts' docs and the module list.
  const named = new Set(['scripts/add-module.mjs', 'scripts/init-repo-setup.ps1', 'scripts/init-repo-setup.test.mjs', 'scripts/README.md']);
  const sources = /\.(cs|csproj|slnx|ts|tsx|css|sh|props)$/;
  // The files scripts/generate-modules.py writes list every module: init-repo-setup writes them again without the removed ones.
  const generated = /\.g\.(cs|props|ts)$/;
  for (const f of files.filter((f) => sources.test(f) && !named.has(f) && !generated.test(f) && !f.includes('/generated/'))) {
    if (owned.some((p) => f === p || f.startsWith(`${p}/`))) continue;
    const text = readFileSync(resolve(root, f), 'utf8');
    const left = untaggedLines(text, 'InvoiceDocuments').filter((l) => /InvoiceDocuments|invoiceDocuments|invoice-documents/.test(l));
    assert.deepEqual(left, [], `${f} mentions InvoiceDocuments outside its [module:InvoiceDocuments] tags`);
  }
});

/** A copy of the repository without .git: init-repo-setup changes it in place. */
function copyOfRepository(t) {
  const dir = mkdtempSync(join(tmpdir(), 'init-repo-setup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  for (const f of all.split('\n').filter((f) => f && existsSync(resolve(root, f)))) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    cpSync(resolve(root, f), join(dir, f));
  }
  return dir;
}

const init = (dir, keep, ...more) =>
  execFileSync('pwsh', ['-NoProfile', '-File', 'scripts/init-repo-setup.ps1', '-Keep', keep, '-Name', 'Demo App',
    '-Description', 'A demo product for the tests', '-PortBlock', '7', ...more], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });

test('-Keep takes a comma separated list, as pwsh -File passes it', { timeout: 120_000 }, () => {
  const out = init(root, 'Files,Notifications', '-DryRun');
  assert.match(out, /keeping Identity, Multitenancy, Auditing, Files, Notifications; removing/);
});

test('init-repo-setup moves the ports to the product\'s block and leaves no test that fails', { timeout: 120_000 }, async (t) => {
  const dir = copyOfRepository(t);
  init(dir, 'none');
  assert.equal(JSON.parse(readFileSync(join(dir, 'ports.json'), 'utf8')).ports.app, 20700);
  assert.match(readFileSync(join(dir, 'docker-compose.yml'), 'utf8'), /^name: demo-app\r?$/m);
  assert.match(readFileSync(join(dir, '.env.example'), 'utf8'), /^POSTGRES_DB=trislab_demo_app\r?$/m);
  assert.deepEqual(checkPorts(dir), []);

  // The tests of the scripts that stay in the product run green.
  assert.ok(!existsSync(join(dir, 'scripts/init-repo-setup.test.mjs')), 'the test of the deleted script stays');
  const { PARTS } = await import(pathToFileURL(join(dir, 'scripts/affected-tests.mjs')).href);
  const [command] = PARTS.scripts;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;   // otherwise the inner runner reports to this one and always exits 0
  execFileSync(process.execPath, command.split(' ').slice(1), { cwd: dir, env, stdio: 'pipe' });
});

/** Every file under `dir` (not node_modules), as relative paths with forward slashes. */
function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name === '.git') return [];
    const full = join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [relative(base, full).replaceAll('\\', '/')];
  });
}

/** No path of a coding rule points at nothing. A line with a comment (a product's own modules) may match no file yet. */
function assertRulePathsMatch(dir) {
  const all = walk(dir);
  for (const f of all.filter((x) => x.startsWith('.claude/rules/'))) {
    const front = readFileSync(join(dir, f), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    for (const [, glob] of front.matchAll(/^[ \t]*- "([^"]+)"[ \t]*\r?$/gm)) {
      assert.ok(all.some((x) => matchesGlob(x, glob)), `${f}: the path ${glob} matches no file`);
    }
  }
}

test('init-repo-setup keeps only the rule paths of the samples that stay', { timeout: 180_000 }, (t) => {
  const dir = copyOfRepository(t);
  init(dir, 'Tickets');
  assertRulePathsMatch(dir);
  assert.match(readFileSync(join(dir, '.claude/rules/security.md'), 'utf8'), /"src\/Samples\/\*\*"/);
});

test('init-repo-setup gives the copy its own identity and leaves no name of the starter', { timeout: 180_000 }, (t) => {
  const dir = copyOfRepository(t);
  const out = init(dir, 'Files,Notifications');   // pwsh -File passes the list as one string
  assert.match(out, /Demo App \(demo-app\): keeping Identity, Multitenancy, Auditing, Files, Notifications/);
  const read = (f) => readFileSync(join(dir, f), 'utf8');

  // The name of the product is in the README title and the head of AGENTS.md, the starter's is nowhere.
  assert.equal(read('README.md').split('\n')[0], '# Demo App');
  assert.match(read('README.md'), /A demo product for the tests\./);
  assert.doesNotMatch(read('README.md').split('\n')[0], /starter/i);
  assert.match(read('AGENTS.md').split('\n').slice(0, 4).join('\n'), /`demo-app`: A demo product for the tests/);
  assert.match(read('AGENTS.md'), /\*\*For:\*\* Demo App, a multi-tenant SaaS product/);
  assert.match(read('AGENTS.md'), /\*\*Released as:\*\* a tag `vX\.Y\.Z`, made by the `release` skill\./);
  assert.match(read('AGENTS.md'), /^## Role$/m);

  // The template's name is left only where the product refers to the template it came from.
  const allowed = new Set(['docs/upgrading/README.md']);
  const scanned = walk(dir).filter((f) => !allowed.has(f)
    && (f === 'AGENTS.md' || f === 'README.md' || f.startsWith('docs/') || (f.startsWith('clients/') && !f.includes('/generated/') && !f.endsWith('.png'))));
  for (const f of scanned) {
    const text = read(f);
    for (const word of [/tl-product-saas/, /Starter Kit/, /template-saas\/v/, /Multi-tenant SaaS starter/, /trislab_saas/]) {
      assert.doesNotMatch(text, word, `${f} still has ${word}`);
    }
  }
  for (const f of ['.claude/rules/docker.md', 'docs/local-ports.md', 'docs/getting-started.md']) assert.doesNotMatch(read(f), /tl-product-saas|trislab_saas/, f);
  assert.equal(JSON.parse(read('clients/admin/package.json')).name, 'demo-app-admin');
  assert.equal(JSON.parse(read('clients/dashboard/package-lock.json')).name, 'demo-app-dashboard');
  assert.match(read('clients/dashboard/index.html'), /<title>Demo App - Dashboard<\/title>/);
  assert.match(read('clients/admin/index.html'), /<title>Demo App - Admin<\/title>/);
  assert.equal(JSON.parse(read('clients/dashboard/src/locales/en-US/auth.json'))['shell.tagline'], 'A demo product for the tests');
  assert.equal(JSON.parse(read('clients/admin/src/locales/sl-SI/auth.json'))['tagline.product'], 'A demo product for the tests');
  assert.match(read('clients/dashboard/tests/auth/login.spec.ts'), /getByText\("A demo product for the tests"\)/);

  // What only the template needs is gone, with the rows and links that named it.
  for (const gone of ['scripts/init', 'scripts/init-repo-setup.ps1', 'scripts/init-repo-setup.test.mjs', 'template-manifest.yaml',
    'docs/template-releases.md', '.agents/skills/init-repo-setup', '.claude/skills/init-repo-setup', '.github/workflows/release-please.yml']) {
    assert.ok(!existsSync(join(dir, gone)), `${gone} stays in the product`);
  }
  assert.doesNotMatch(read('AGENTS.md'), /init-repo-setup|release-template|template-releases|Template-only skills/);
  // Nothing a product keeps names the private planning repository, in Markdown or in code comments.
  // The factory's copies name it as their source, and are not the template's text.
  const copy = /Generated from `[^`]+` \([^)]+\), do not edit here\./;
  for (const f of walk(dir).filter((x) => /\.(md|cs|csproj|ts|tsx|yml|yaml|json|template)$/.test(x) && !x.endsWith('package-lock.json') && x !== 'docs/upgrading/README.md' && !x.startsWith('docs/upgrading/template-v'))) {
    if (f.startsWith('.factory/') || copy.test(read(f))) continue;
    assert.doesNotMatch(read(f), /tl-product-ideas/, `${f} names a private repository`);
    assert.doesNotMatch(read(f), /\bD-\d{2}\b/, `${f} cites a decision number a developer cannot open`);
  }
  // No project reference to a sample folder that is not there: a tagged line goes with its module.
  for (const f of walk(dir).filter((x) => /\.(csproj|slnx)$/.test(x))) {
    for (const m of read(f).matchAll(/(?:Include|Path)="([^"]*Samples[^"]*)"/g)) {
      assert.ok(existsSync(resolve(dirname(join(dir, f)), m[1].replaceAll('\\', '/'))), `${f} references ${m[1]}, which does not exist`);
    }
  }
  // The script is named only where the product refers to its template, and in the test rules of the scripts.
  const mayName = new Set(['docs/upgrading/README.md', 'scripts/affected-tests.mjs', 'scripts/affected-tests.test.mjs']);
  for (const f of walk(dir).filter((x) => !mayName.has(x) && !/\.(png|ico|svg|woff2?|zip)$/.test(x) && !x.endsWith('package-lock.json'))) {
    if (f.startsWith('.factory/') || copy.test(read(f))) continue;
    assert.doesNotMatch(read(f), /init-repo-setup|release-template/, `${f} still names a template-only script or skill`);
  }
  assert.doesNotMatch(read('scripts/README.md'), /init-repo-setup/);
  assert.doesNotMatch(read('docs/modules.md'), /init-repo-setup/);

  // With no sample kept, no coding rule names one.
  assertRulePathsMatch(dir);
  for (const f of walk(dir).filter((x) => x.startsWith('.claude/rules/'))) assert.doesNotMatch(read(f), /^[ \t]*- "src\/Samples\//m, f);

  // Every relative link of the top documents resolves.
  for (const f of ['README.md', 'AGENTS.md', 'scripts/README.md', ...walk(join(dir, 'docs')).filter((x) => x.endsWith('.md')).map((x) => `docs/${x}`)]) {
    for (const m of read(f).matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)(?:#[^)]*)?\)/g)) {
      assert.ok(existsSync(resolve(dirname(join(dir, f)), m[1])), `${f} links to ${m[1]}, which does not exist`);
    }
  }
  assert.deepEqual(checkPorts(dir), []);
});

test('the template manifest check passes with the init templates in place', () => {
  execFileSync('pwsh', ['-NoProfile', '-File', 'scripts/check-template-manifest.ps1'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
});

test('the init templates exist and fill every placeholder the script knows', () => {
  const known = new Set(['Name', 'Description', 'Slug', 'DashboardPort', 'AdminPort']);
  for (const f of ['readme.template', 'agents-header.template']) {
    const text = readFileSync(resolve(root, 'scripts/init', f), 'utf8');
    for (const m of text.matchAll(/\{\{([A-Za-z]+)\}\}/g)) assert.ok(known.has(m[1]), `scripts/init/${f}: unknown placeholder ${m[1]}`);
  }
});

test('the template release-please workflow runs only in the template repository', () => {
  const workflow = readFileSync(resolve(root, '.github/workflows/release-please.yml'), 'utf8');
  assert.match(workflow, /github\.repository == 'TrislabCompany\/tl-product-saas'/);
});
