// Run: node --test scripts/precheck.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checks } from './precheck.mjs';

test('Markdown is linted only when it changed, the manifest always', () => {
  assert.deepEqual(
    checks(['src/a.cs']).map((c) => c.name),
    ['template manifest'],
  );
  assert.deepEqual(
    checks(['docs/a.md']).map((c) => c.name),
    ['markdown lint', 'template manifest'],
  );
});
