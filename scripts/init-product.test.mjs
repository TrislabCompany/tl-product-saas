// Checks of what init-product removes with a framework module, without running it (it is template-only and
// deletes itself): every file it lists exists, and no file outside the tags and the list mentions the module.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { checkPorts } from './ports.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = readFileSync(resolve(root, 'scripts/init-product.ps1'), 'utf8').replace(/\r\n/g, '\n');
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'src', 'clients', 'scripts'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean);

/** The paths init-product deletes with a module, from its `$sampleFiles` entry (`  Name = @(` up to the closing `)`). */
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

test('every path init-product removes with InvoiceDocuments exists', () => {
  const paths = ownedPaths('InvoiceDocuments');
  assert.ok(paths.length > 0);
  for (const p of paths) assert.ok(existsSync(resolve(root, p)), `${p} is listed for InvoiceDocuments but does not exist`);
});

test('InvoiceDocuments appears only in tagged lines, its own files and the files edited by name', () => {
  const owned = ownedPaths('InvoiceDocuments');
  // Edited by name or not shipped to a product: the script, its test, the scripts' docs and the module list.
  const named = new Set(['scripts/add-module.mjs', 'scripts/init-product.ps1', 'scripts/init-product.test.mjs', 'scripts/README.md']);
  const sources = /\.(cs|csproj|slnx|ts|tsx|css|sh|props)$/;
  for (const f of files.filter((f) => sources.test(f) && !named.has(f) && !f.includes('/generated/'))) {
    if (owned.some((p) => f === p || f.startsWith(`${p}/`))) continue;
    const text = readFileSync(resolve(root, f), 'utf8');
    const left = untaggedLines(text, 'InvoiceDocuments').filter((l) => /InvoiceDocuments|invoiceDocuments|invoice-documents/.test(l));
    assert.deepEqual(left, [], `${f} mentions InvoiceDocuments outside its [module:InvoiceDocuments] tags`);
  }
});

/** A copy of the repository without .git: init-product changes it in place. */
function copyOfRepository(t) {
  const dir = mkdtempSync(join(tmpdir(), 'init-product-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  for (const f of all.split('\n').filter((f) => f && existsSync(resolve(root, f)))) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    cpSync(resolve(root, f), join(dir, f));
  }
  return dir;
}

const init = (dir, keep, ...more) =>
  execFileSync('pwsh', ['-NoProfile', '-File', 'scripts/init-product.ps1', '-Keep', keep, '-Slug', 'demo-app', '-PortBlock', '7', ...more],
    { cwd: dir, encoding: 'utf8', stdio: 'pipe' });

test('-Keep takes a comma separated list, as pwsh -File passes it', { timeout: 120_000 }, () => {
  const out = init(root, 'Files,Notifications', '-DryRun');
  assert.match(out, /keeping Identity, Multitenancy, Auditing, Files, Notifications; removing/);
});

test('init-product moves the ports to the product\'s block and leaves no test that fails', { timeout: 120_000 }, async (t) => {
  const dir = copyOfRepository(t);
  init(dir, 'none');
  assert.equal(JSON.parse(readFileSync(join(dir, 'ports.json'), 'utf8')).ports.app, 20700);
  assert.match(readFileSync(join(dir, 'docker-compose.yml'), 'utf8'), /^name: demo-app\r?$/m);
  assert.match(readFileSync(join(dir, '.env.example'), 'utf8'), /^POSTGRES_DB=trislab_demo_app\r?$/m);
  assert.deepEqual(checkPorts(dir), []);

  // The tests of the scripts that stay in the product run green.
  assert.ok(!existsSync(join(dir, 'scripts/init-product.test.mjs')), 'the test of the deleted script stays');
  const { PARTS } = await import(pathToFileURL(join(dir, 'scripts/affected-tests.mjs')).href);
  const [command] = PARTS.scripts;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;   // otherwise the inner runner reports to this one and always exits 0
  execFileSync(process.execPath, command.split(' ').slice(1), { cwd: dir, env, stdio: 'pipe' });
});

test('the template release workflow runs only in the template repository', () => {
  const workflow = readFileSync(resolve(root, '.github/workflows/template-release.yml'), 'utf8');
  assert.match(workflow, /github\.repository == 'TrislabCompany\/tl-product-saas' &&/);
});
