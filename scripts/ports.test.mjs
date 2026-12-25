// Run: node --test scripts/ports.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkPorts, moveToBlock, portsOf, REPEATS } from './ports.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A copy of the files that hold ports, to break or move. */
function copy() {
  const dir = mkdtempSync(join(tmpdir(), 'ports-'));
  for (const file of new Set(['ports.json', 'docker-compose.yml', '.env.example', ...REPEATS.map(([file]) => file)])) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(join(root, file), join(dir, file));
  }
  return dir;
}

test('a block owns 100 ports from 20000 + 100n', () => {
  assert.equal(portsOf(0).app, 20000);
  assert.equal(portsOf(7).postgres, 20722);
  assert.equal(portsOf(7).app_prototype, 20726); // the position framework-ui-prototype expects
});

test('ports.json, the configuration and the documents agree', () => {
  assert.deepEqual(checkPorts(root), []);
});

test('a wrong repeat, a fixed port and a wrong ports.json fail', (t) => {
  const dir = copy();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ports = portsOf(1);
  writeFileSync(join(dir, 'ports.json'), JSON.stringify({ block: 1, ports: { ...ports, api: 5030 } }));
  writeFileSync(join(dir, 'new.config.ts'), 'export default { server: { port: 5173 } };\n');
  writeFileSync(join(dir, 'Other.cs'), 'const int AdminPort = 5174;\n');
  writeFileSync(join(dir, 'other.yml'), 'url: http://localhost:3000\n');
  writeFileSync(join(dir, 'clients/admin/public/config.json'), `{ "PUBLIC_DASHBOARD_URL": "http://localhost:${ports.app}" }`);
  writeFileSync(join(dir, 'serve.mjs'), "const url = 'http://+:5001';\n");
  writeFileSync(join(dir, 'serve.js'), "const url = 'http://*:5002';\n");
  writeFileSync(join(dir, 'serve.ps1'), "$env:ASPNETCORE_URLS = 'http://[::]:5003'\n");
  writeFileSync(join(dir, 'serve.test.mjs'), "const sample = 'http://localhost:5004';\n");
  const errors = checkPorts(dir).join('\n');
  for (const expected of ['ports.json: api is 5030', 'new.config.ts:1: 5173', 'Other.cs:1: 5174', 'other.yml:1: 3000', 'config.json:1:', 'serve.mjs:1: 5001', 'serve.js:1: 5002', 'serve.ps1:1: 5003']) {
    assert.ok(errors.includes(expected), `${expected} not reported in:\n${errors}`);
  }
  assert.ok(!errors.includes('5004'), 'a test\'s sample value is reported');
});

test('another block moves every number', (t) => {
  const dir = copy();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  moveToBlock(dir, 42);
  assert.deepEqual(checkPorts(dir), []);
});
