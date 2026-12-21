import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENERATED, UserError, moduleFiles, parseArgs, validate } from './add-module.mjs';

const taken = { modules: ['Catalog', 'Files'], orders: [1000], schemas: ['catalog', 'files'] };

test('--order takes its value, not the module name', () => {
  assert.deepEqual(parseArgs(['--order', '1001', 'Foo']), { name: 'Foo', order: 1001, flags: new Set() });
  assert.equal(parseArgs(['Foo', '--verify']).flags.has('verify'), true);
});

test('a missing or bad --order value, or a second name, is an error', () => {
  assert.throws(() => parseArgs(['Foo', '--order']), UserError);
  assert.throws(() => parseArgs(['Foo', '--order', 'x']), UserError);
  assert.throws(() => parseArgs(['Foo', 'Bar']), UserError);
});

test('a framework module, a sample, a used schema and a used order are refused', () => {
  const ok = { name: 'Invoices', order: 1010 };
  validate(ok, taken);
  for (const name of ['Identity', 'Files', 'Catalog', 'Tickets', 'identity']) assert.throws(() => validate({ ...ok, name }, taken), UserError);
  assert.throws(() => validate({ ...ok, name: 'Public' }, taken), /schema/);
  assert.throws(() => validate({ ...ok, order: 1000 }, taken), /order/);
  assert.throws(() => validate({ ...ok, order: 900 }, taken), /1000/);
  assert.throws(() => validate({ ...ok, name: 'a.b' }, taken), /PascalCase/);
});

test('the module describes itself for the generator, and the generated files are the ones the hosts compile', () => {
  const c = { name: 'Invoices', lower: 'invoices', ns: 'Trislab.Modules.Invoices', rt: 'r', ct: 'c', tt: 't', order: 1000 };
  const meta = JSON.parse(moduleFiles(c)['src/Modules/Invoices/module.json']);
  assert.equal(meta.moduleType, 'Trislab.Modules.Invoices.InvoicesModule');
  assert.deepEqual(meta.mediator, ['Trislab.Modules.Invoices.Contracts.InvoicesContractsMarker', 'Trislab.Modules.Invoices.InvoicesModule']);
  assert.ok(GENERATED.includes('src/Host/App.Api/Modules.g.cs') && GENERATED.includes('src/Host/Modules.g.props') && GENERATED.includes('src/App.slnx'));
});

test('the module declares its schema and a tenant isolation test', () => {
  const c = { name: 'Invoices', lower: 'invoices', ns: 'Trislab.Modules.Invoices', rt: 'r', ct: 'c', tt: 't', order: 1000 };
  const files = moduleFiles(c);
  const context = files['r/Data/InvoicesDbContext.cs'] ?? Object.entries(files).find(([p]) => p.endsWith('InvoicesDbContext.cs'))[1];
  assert.match(context, /public const string Schema = "invoices"/);
  assert.ok(Object.keys(files).some((p) => p.endsWith('InvoicesTenantIsolationTests.cs')));
});

test('the images copy all of src/, so a product module under src/Modules builds in them', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['src/Host/App.Api/Dockerfile', 'src/Host/App.DbMigrator/Dockerfile']) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(text, /^COPY src\/ src\/$/m, `${f} restores and publishes from a copy of src/`);
  }
  assert.doesNotMatch(readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8'), /src\/Modules/);
});
