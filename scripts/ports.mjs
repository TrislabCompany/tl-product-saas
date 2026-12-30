#!/usr/bin/env node
// The local ports of this repository (docs/local-ports.md): ports.json holds them, its configuration and docs
// repeat them, and this script keeps the two equal.
//
//   node scripts/ports.mjs             # checks, as ci / ci and scripts/precheck.mjs do
//   node scripts/ports.mjs --block <n> # moves everything to block n (scripts/init-repo-setup.ps1)
//
// A new service gets its position below and its places in REPEATS.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Each service's position in a block: block n owns 20000 + 100n to 20099 + 100n.
export const SERVICES = {
  app: 0,
  admin: 1,
  aspire: 15,
  postgres: 22,
  api: 2,
  api_https: 3,
  app_bff: 4,
  admin_bff: 5,
  app_dev: 6,
  admin_dev: 7,
  app_preview: 8,
  admin_preview: 9,
  apphost_postgres: 10,
  cache: 11,
  storage: 12,
  pgadmin: 13,
  redisinsight: 14,
  apphost_https: 16,
  apphost_http: 17,
  apphost_otlp: 18,
  apphost_mcp: 19,
  apphost_resources: 20,
  app_prototype: 26,
};

export const portsOf = (block) =>
  Object.fromEntries(Object.entries(SERVICES).map(([key, position]) => [key, 20000 + 100 * block + position]));

// Every place that repeats a number: [file, pattern with the number as its first group, service]. Each pattern
// must match, and every match must be that service's port. Configs that can read ports.json do, and are not here.
const env = (name) => new RegExp(`^${name}=.*?(\\d+)$`, 'gm');
const compose = (name) => new RegExp(`\\$\\{${name}:-(\\d+)\\}`, 'g');
const setting = (name) => new RegExp(`"${name}": "[a-z]+://localhost:(\\d+)`, 'g');
const profile = (name, key) => new RegExp(`"${name}": \\{[^{}]*?"${key}": "[^"]*?localhost:(\\d+)`, 'g');
const API_LAUNCH = 'src/Host/App.Api/Properties/launchSettings.json';
const WEB_LAUNCH = 'src/Host/App.Web/Properties/launchSettings.json';
const HOST_LAUNCH = 'src/Host/App.AppHost/Properties/launchSettings.json';
const API_SETTINGS = 'src/Host/App.Api/appsettings.Development.json';

export const REPEATS = [
  ['docker-compose.yml', compose('WEB_PORT'), 'app'],
  ['docker-compose.yml', compose('ADMIN_PORT'), 'admin'],
  ['docker-compose.yml', compose('POSTGRES_PORT'), 'postgres'],
  ['docker-compose.yml', compose('ASPIRE_PORT'), 'aspire'],
  ['.env.example', env('WEB_PORT'), 'app'],
  ['.env.example', env('ADMIN_PORT'), 'admin'],
  ['.env.example', env('POSTGRES_PORT'), 'postgres'],
  ['.env.example', env('ASPIRE_PORT'), 'aspire'],
  ['.env.example', env('S3_PUBLIC_ENDPOINT'), 'app'],
  ['.env.example', env('PUBLIC_DASHBOARD_URL'), 'app'],
  [API_LAUNCH, /"applicationUrl": "(?:https:[^";]*;)?http:\/\/localhost:(\d+)"/g, 'api'],
  [API_LAUNCH, /"applicationUrl": "https:\/\/localhost:(\d+)/g, 'api_https'],
  [WEB_LAUNCH, profile('dashboard', 'applicationUrl'), 'app_bff'],
  [WEB_LAUNCH, profile('admin', 'applicationUrl'), 'admin_bff'],
  [WEB_LAUNCH, setting('API_UPSTREAM'), 'api'],
  [WEB_LAUNCH, setting('STORAGE_UPSTREAM'), 'storage'],
  [HOST_LAUNCH, /"applicationUrl": "https:\/\/localhost:(\d+)/g, 'apphost_https'],
  [HOST_LAUNCH, /"applicationUrl": "(?:https:[^";]*;)?http:\/\/localhost:(\d+)"/g, 'apphost_http'],
  [HOST_LAUNCH, setting('ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL'), 'apphost_otlp'],
  [HOST_LAUNCH, setting('ASPIRE_DASHBOARD_MCP_ENDPOINT_URL'), 'apphost_mcp'],
  [HOST_LAUNCH, setting('ASPIRE_RESOURCE_SERVICE_ENDPOINT_URL'), 'apphost_resources'],
  [API_SETTINGS, /"AllowedOrigins": \[ "http:\/\/localhost:(\d+)"/g, 'admin_dev'],
  [API_SETTINGS, /"AllowedOrigins": \[ "[^"]+", "http:\/\/localhost:(\d+)"/g, 'app_dev'],
  [API_SETTINGS, setting('DefaultOrigin'), 'app_dev'],
  [API_SETTINGS, setting('OriginUrl'), 'api_https'],
  [API_SETTINGS, setting('Endpoint'), 'apphost_otlp'],
  ['.vscode/launch.json', setting('ASPNETCORE_URLS'), 'api'],
  ['clients/admin/public/config.json', setting('PUBLIC_DASHBOARD_URL'), 'app_dev'],
  ['clients/admin/src/env.ts', /\?\? "http:\/\/localhost:(\d+)"/g, 'app_dev'],
  ['src/Host/App.Api/Requests/Identity/identity-roles.http', /^@baseUrl = https:\/\/localhost:(\d+)/gm, 'api_https'],
  ['src/Host/App.Api/Requests/Identity/identity-token.http', /^@baseUrl = https:\/\/localhost:(\d+)/gm, 'api_https'],
  ['src/Host/App.Api/Requests/Identity/identity-users.http', /^@baseUrl = https:\/\/localhost:(\d+)/gm, 'api_https'],
  ['src/Host/App.Api/Requests/Multitenancy/tenants.http', /^@baseUrl = https:\/\/localhost:(\d+)/gm, 'api_https'],
  ['src/Host/App.Api/Requests/root-and-health.http', /^@baseUrl = https:\/\/localhost:(\d+)/gm, 'api_https'],
  ['src/Host/App.Api/Trislab.Api.http', /Address = http:\/\/localhost:(\d+)/g, 'api'],
  // The table of docs/local-ports.md: | service | `key` | number | set in |
  ...Object.keys(SERVICES).map((key) => ['docs/local-ports.md', new RegExp(`\\| \`${key}\` \\| (\\d+) \\|`, 'g'), key]),
];

// Any other fixed port on the developer's machine, in a configuration file, a script, a host's code or a document.
// Tests are not scanned: their ports are sample values.
const FIXED = [
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\/\/(?:\+|\*|\[::1?\])):(\d{2,5})/g,
  /PORT[A-Z0-9_]*(?::-|\s*\?\?\s*|=)(\d{2,5})/g,
  /--port[ =](\d{2,5})/g,
  /\b(?!targetPort\b)(?:port|\w*Port)["']?\s*[:=]\s*(\d{2,5})\b/g,
  /WithHostPort\((\d{2,5})/g,
  /^\s*-\s*["']?(\d{2,5}):\d{2,5}["']?\s*$/gm,
];
// Not ports this repository opens: [file, number].
const ALLOWED = [
  ['src/Host/App.Api/appsettings.json', 587], // the mail server's own port
  ['.factory/factory.yaml', 14318], // the shared local collector of tl-platform: connected to, never opened here
  // The standard ports of a Postgres or Redis URL that names none.
  ['src/Host/App.Api/Platform/PlatformConfiguration.cs', 5432],
  ['src/Host/App.Api/Platform/PlatformConfiguration.cs', 6379],
];

const SCANNED = /(\.(json|ya?ml|http|md|sh|ps1|cs|ts|tsx|js|cjs|mjs)|\.env\.example)$/;
const SKIPPED = /(^|\/)(node_modules|bin|obj|dist|\.git|tests|Tests|Migrations|generated|openapi|locales|test-results|playwright-report|[^/]*\.Tests)(\/|$)|package-lock\.json$|\.test\.mjs$/;

function listFiles(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter((f) => f && existsSync(join(root, f)));
  } catch {
    // Not a git repository (a copy of the files): every file.
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(root, join(e.parentPath, e.name)).replaceAll('\\', '/'));
  }
}

const scanned = (root) => listFiles(root).filter((f) => SCANNED.test(f) && !SKIPPED.test(f) && f !== 'ports.json');
const read = (root, file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** The product's name: the compose project, which also names the AppHost's containers, volumes and database. */
export const databaseOf = (name) => `trislab_${name.replace('tl-product-', '').replaceAll('-', '_')}`;

/** The problems, empty when ports.json, the configuration and the documents agree. */
export function checkPorts(root) {
  const { block, ports } = JSON.parse(read(root, 'ports.json'));
  if (!Number.isInteger(block) || block < 0 || block > 99) return [`ports.json: block ${block} is not 0 to 99`];
  const errors = [];
  const expected = portsOf(block);
  for (const key of new Set([...Object.keys(expected), ...Object.keys(ports)])) {
    if (ports[key] !== expected[key]) errors.push(`ports.json: ${key} is ${ports[key]}, block ${block} gives ${expected[key]}`);
  }

  for (const [file, pattern, key] of REPEATS) {
    if (!existsSync(join(root, file))) {
      errors.push(`${file}: missing; take it out of REPEATS in scripts/ports.mjs`);
      continue;
    }
    const text = read(root, file);
    const found = [...text.matchAll(pattern)];
    if (found.length === 0) errors.push(`${file}: no port of ${key} found (${pattern.source})`);
    for (const m of found) {
      if (Number(m[1]) !== expected[key]) errors.push(`${file}:${lineOf(text, m.index)}: ${m[1]} should be ${key} ${expected[key]}`);
    }
  }

  const own = new Set(Object.values(expected));
  for (const file of scanned(root)) {
    const text = read(root, file);
    for (const pattern of FIXED) {
      for (const m of text.matchAll(pattern)) {
        const port = Number(m[1]);
        const line = text.slice(text.lastIndexOf('\n', m.index) + 1).split('\n', 1)[0];
        // A port inside a container: RedisInsight's setting for the cache.
        if (own.has(port) || line.includes('RI_REDIS_PORT') || ALLOWED.some(([f, p]) => f === file && p === port)) continue;
        errors.push(`${file}:${lineOf(text, m.index)}: ${port} is not a port of block ${block}`);
      }
    }
  }

  const name = existsSync(join(root, 'docker-compose.yml')) ? /^name:\s*(\S+)/m.exec(read(root, 'docker-compose.yml'))?.[1] : undefined;
  if (!name) errors.push('docker-compose.yml: no `name:`, which names the AppHost\'s containers and volumes');
  else if (!read(root, '.env.example').includes(`\nPOSTGRES_DB=${databaseOf(name)}\n`)) {
    errors.push(`.env.example: POSTGRES_DB should be ${databaseOf(name)}, as the AppHost names it from the compose name`);
  }
  return [...new Set(errors)];
}

/** Writes block `block` into ports.json and every file that repeats a number. Returns the changed files. */
export function moveToBlock(root, block) {
  if (!Number.isInteger(block) || block < 0 || block > 99) throw new Error(`block ${block} is not 0 to 99`);
  const old = JSON.parse(read(root, 'ports.json')).ports;
  const ports = portsOf(block);
  const next = new Map(Object.entries(old).map(([key, port]) => [String(port), String(ports[key])]));
  const numbers = new RegExp(`(?<![\\d.])(${[...next.keys()].join('|')})(?!\\d)`, 'g');
  const changed = ['ports.json'];
  writeFileSync(join(root, 'ports.json'), `${JSON.stringify({ block, ports }, null, 2)}\n`);
  for (const file of scanned(root)) {
    const text = readFileSync(join(root, file), 'utf8');
    const moved = text.replace(numbers, (n) => next.get(n));
    if (moved === text) continue;
    writeFileSync(join(root, file), moved);
    changed.push(file);
  }
  return changed;
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const at = argv.indexOf('--block');
  if (at >= 0) {
    const changed = moveToBlock(root, Number(argv[at + 1]));
    console.log(`ports: block ${argv[at + 1]} written to ${changed.length} files`);
  }
  const errors = checkPorts(root);
  for (const error of errors) console.log(`ports: ${error}`);
  console.log(errors.length ? `ports: FAILED (${errors.length} problems, docs/local-ports.md)` : 'ports: OK');
  process.exitCode = errors.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
