import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UserError, insertAtAnchor, moduleFiles, parseArgs, removeBlock, validate } from './add-module.mjs';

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

test('a block is inserted before its anchor and taken out again, byte for byte', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = `a${eol}    // [product-modules] anchor${eol}b${eol}`;
    const { text: after, block } = insertAtAnchor(text, '[product-modules]', ['x', 'y'], 'f');
    assert.equal(after, `a${eol}    x${eol}    y${eol}    // [product-modules] anchor${eol}b${eol}`);
    assert.equal(removeBlock(after, block), text);
  }
});

test('a missing anchor throws, and a block that changed is not taken out', () => {
  assert.throws(() => insertAtAnchor('nothing', '[product-modules]', ['x'], 'f'), /no "\[product-modules\]" anchor/);
  assert.equal(removeBlock('changed', 'x\n'), null);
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
