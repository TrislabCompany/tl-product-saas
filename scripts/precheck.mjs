#!/usr/bin/env node
// What ci / ci runs on a change without building or testing it, run locally
// before a pull request: Markdown lint on the changed files, the local ports and the template manifest.
// This repository's own checks: keep them equal to its CI.
//
//   node scripts/precheck.mjs              # against origin/main
//   node scripts/precheck.mjs --base <ref> # against another branch
//
// A check whose tool or packages are missing is NOT RUN, never passed. Exits 1
// when a check fails. The tests are separate: node scripts/affected-tests.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MARKDOWNLINT = 'markdownlint-cli2@0.24.0'; // the version CI pins
// CI's config for a repository without its own .markdownlint* file.
const MARKDOWN_CONFIG = '{ "config": { "default": true, "MD013": false, "MD024": { "siblings_only": true }, "MD033": false, "MD041": false, "MD060": false } }';
const NOT_INSTALLED = /MODULE_NOT_FOUND|Cannot find module|Cannot find package/;

function git(...args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

/** The files that differ from where the branch left the base, committed or not, new ones included. */
function changedFiles(base) {
  const since = git('merge-base', base, 'HEAD') || base;
  const names = [
    ...git('diff', '--name-only', '--diff-filter=d', since).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ];
  return [...new Set(names.filter(Boolean))].sort();
}

/** CI's default config, written inside .git so that it is never committed. */
function markdownConfig() {
  if (readdirSync('.').some((f) => f.startsWith('.markdownlint'))) return [];
  const path = join(git('rev-parse', '--absolute-git-dir'), '.markdownlint-cli2.jsonc');
  writeFileSync(path, MARKDOWN_CONFIG);
  return ['--config', path];
}

function onPath(tool) {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .some((dir) => ['', '.exe', '.cmd'].some((ext) => existsSync(join(dir, tool + ext))));
}

/** { status, output }, status null when the tool is missing. */
function run([tool, ...args]) {
  if (!onPath(tool)) return { status: null, output: `${tool} is not installed` };
  const options = { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 };
  // npx and pnpm are .cmd files on Windows, which need a shell.
  const r =
    process.platform === 'win32'
      ? spawnSync([tool, ...args.map((a) => `"${a}"`)].join(' '), { ...options, shell: true })
      : spawnSync(tool, args, options);
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.status !== 0 && NOT_INSTALLED.test(output)) {
    return { status: null, output: 'its packages are not installed here (see the README)' };
  }
  return { status: r.status ?? 1, output };
}

/** What to run for these changed files. */
export function checks(files) {
  const markdown = files.filter((f) => f.endsWith('.md'));
  const list = [];
  if (markdown.length) {
    list.push({ name: 'markdown lint', command: ['npx', '--yes', MARKDOWNLINT, ...markdownConfig(), ...markdown] });
  }
  list.push({ name: 'local ports', command: ['node', 'scripts/ports.mjs'] });
  list.push({ name: 'template manifest', command: ['pwsh', '-NoProfile', '-File', 'scripts/check-template-manifest.ps1'] });
  return list;
}

function main() {
  process.chdir(resolve(import.meta.dirname, '..'));
  const at = process.argv.indexOf('--base');
  const files = changedFiles(at > 0 ? process.argv[at + 1] : 'origin/main');
  if (files.length === 0) return console.log('precheck: nothing changed');

  console.log(`precheck: ${files.length} changed files`);
  let failed = 0;
  let skipped = 0;
  for (const { name, command, missing } of checks(files)) {
    const r = missing ? { status: null, output: missing } : run(command);
    if (r.status === null) {
      skipped += 1;
      console.log(`  NOT RUN  ${name}: ${r.output}`);
    } else if (r.status !== 0) {
      failed += 1;
      console.log(`  FAILED   ${name}`);
      for (const line of r.output.split('\n').slice(-15)) console.log(`    ${line.slice(0, 200)}`);
    } else {
      console.log(`  ok       ${name}`);
    }
  }
  console.log(
    `${failed} failed, ${skipped} not run` +
      (skipped ? '; say in the pull request what was not run' : '') +
      '. The tests are separate: node scripts/affected-tests.mjs',
  );
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
