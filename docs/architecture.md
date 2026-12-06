# Architecture

How the parts of the product fit together.

## 1. A modular monolith

The API is one .NET 11 process made of modules. Each module is a bounded context with its own entities, its own `DbContext` and its own endpoints under `/api/v1/<module>`, built as vertical slices: one folder per feature, with its command or query, handler, validator and endpoint. Modules talk to each other only through each other's `.Contracts` project, or through integration events with an outbox in Postgres. The building blocks in `src/BuildingBlocks` give every module the same persistence, caching, eventing, jobs, mail, storage, quotas and web conventions. [modules.md](modules.md) lists the modules.

Every tenant's data is in the same database, kept apart by a tenant column that EF Core filters on in every query. The host runs in one of two tenancy modes, set by `TenancyOptions:Mode` ([configuration.md](configuration.md#2a-tenancy-mode)):

- **Multi-tenant** (the default, a SaaS product): many tenants from a tenant catalog. A request names its tenant in the `tenant` header, and a user signs in within one tenant.
- **Single-tenant** (a webapp): one fixed tenant, set in configuration. There is no tenant catalog, sign-up, plan, quota or product admin console, and a request names no tenant: the server always resolves the fixed tenant, and a token still carries its tenant claim. The data is still stamped with the tenant, so a module's code is the same in both modes.

The `Tenancy` building block (`Trislab.Framework.Tenancy`) resolves the tenant and owns the event, outbox and job tenant scopes in both modes: `AddTrislabTenancy()` in `Program.cs` before the platform and the modules, and `UseTrislabTenancy()` before `UseTrislabPlatform`. The Multitenancy module adds only what a multi-tenant product needs on top: the tenant catalog behind the resolver, sign-up, the lifecycle and the product admin endpoints. Every module declares the modes it supports (`IModule.SupportedTenancyModes`), and start-up refuses a module registered in a mode it doesn't support ([modules.md](modules.md#5-tenancy-modes)).

## 2. Images and apps

The repository builds four images, listed in `platform.yaml`. Each Environment runs them as three apps of one stamp, a Container Apps environment in Azure:

| Image | Built from | Runs as | What it does |
| --- | --- | --- | --- |
| `dashboard` | `clients/dashboard/Dockerfile`, context the repository root | The app `dashboard`, with the stamp's default hostname | The web app (`src/Host/App.Web`) on port 8080: it serves the tenant app and is its backend-for-frontend (BFF), which keeps the session and passes `/api` to the API with the session's token; it passes `/storage` to the storage |
| `admin` | `clients/admin/Dockerfile`, context the repository root | The app `admin`, with a hostname of its own | The same web app with `Bff:App=admin`, serving the product admin console |
| `api` | `src/Host/App.Api/Dockerfile` | The app `api`, with internal ingress and no hostname | The API on port 8080 |
| `migrator` | `src/Host/App.DbMigrator/Dockerfile` | The init container of `api` | Migrates and seeds the database, then exits |

Every image runs as a non-root user, and every base image is pinned by digest. The three apps listen on port 8080 and answer `/healthz` and `/readyz`, which the platform probes. The API is ready only while its database checks pass, and the cache's too when it has one. The details-only checks (storage) are left out of `/readyz`: files fail while storage is down, but the rest of the app works. `/api/health/details` lists every check, for Admins and product admins.

## 3. Backing services

The backing services come from the stamp, not from this repository. Each is an entry under `data` in the stamp's `stamp.yaml`, and the app gets the same setting whoever runs it ([configuration.md](configuration.md)):

| Service | In a dev stamp | Setting | Without it |
| --- | --- | --- | --- |
| `postgres` | A container, `ca-<stamp>-postgres`; Neon where the stamp chooses it | `DATABASE_URL` | Nothing starts |
| `storage` | A container, `ca-<stamp>-storage`, S3-compatible | `S3_*` | Files go to the replica's disk and are lost on restart |
| `cache` | Not in a dev stamp yet; a Valkey container or Upstash when the stamp adds it | `REDIS_URL` | An in-memory cache in each replica |
| `messaging` | A RabbitMQ container when the stamp adds it | `MESSAGING_URL` | Events stay inside the replica, with the outbox in Postgres |

A container service keeps its data only while it runs: after a restart, the migrator and the seed data build the database again. Where the stamp chooses a managed service, such as Neon, the data stays.

## 4. The migrator

`migrator` runs before `api`, in every replica of every new revision (`src/Host/App.DbMigrator/Program.cs`):

1. It waits for Postgres, then takes a Postgres advisory lock (`PostgresMigratorLock.cs`), so only one replica migrates at a time.
2. It applies the tenant catalog's migrations, and seeds the root tenant the first time.
3. It creates the storage bucket where it is missing; a stamp's storage service has already created it.
4. For every tenant, it applies each module's migrations and the seed data: roles, groups, and the tenant's admin user. The root tenant's admin, `saas@trislab.com`, gets `SEED_ADMIN_PASSWORD`; without it, no admin user is seeded.
5. Where `SEED_DEMO` is true, it seeds the demo tenants `trislab` and `example` with users, products, tickets and chat (`DemoSeed/`).
6. It exits. Then `api` starts.

The other replicas wait for the lock, find nothing left to do and exit. When the migrator fails, the new revision never becomes ready, and the previous revision keeps serving. So a revision never serves on a database it doesn't know.

Each module ships its own migrations, in the `Migrations/` folder of its runtime project, and keeps its migrations history in its own schema, so a product that leaves a module out gets none of its tables. Each module started from one `Baseline` migration. The previous revision runs on the migrated database until the new one is ready, so every migration must be backward compatible ([deployment.md](deployment.md)).

## 5. A request, from the browser to the database

```mermaid
flowchart LR
  B["Browser"] -->|"https"| CF["Cloudflare"]
  CF --> D["dashboard: web app (BFF)"]
  D -->|"files, /config.json"| B
  D -->|"/api/..."| A["api"]
  D -->|"/storage/..."| S["storage"]
  A --> P[("Postgres")]
  A --> S
```

- The browser talks only to a front end, on its hostname, through Cloudflare. In a sandbox, Cloudflare Access asks for a sign-in first; one Access application covers the front end, its API and its files.
- The web app answers the files of the React build, with the security headers nginx sent. A path that isn't a file gets `index.html`, and the router in the browser shows the page.
- Its BFF (the framework's `Trislab.Framework.Bff`, D-46) keeps the session: a sign-in goes through it like any `/api` call, and it keeps the answer's tokens, refreshes them, and revokes the session at sign-out (`POST /bff/logout`). The browser holds only the cookie `__Host-bff` (httpOnly, Secure, SameSite=Strict), and every unsafe call needs the header `X-CSRF`. The BFF names the app to the API (`X-Trislab-App: dashboard`), never the browser.
- It passes every request under `/api` to `api`, at `http://ca-<stamp>-api` inside the stamp, with the path unchanged and the session's token, and streams the answer, so server-sent events and the SignalR hub work. The page and the API share one origin, so the API needs no CORS settings.
- Files go straight between the browser and the storage, through `/storage`: the API hands out presigned URLs on the page's own hostname (`S3_PUBLIC_ENDPOINT`), and the web app passes them to `http://ca-<stamp>-storage:9000` with the page's `Host` unchanged, because the signature covers it.
- Until the stamp has a cache, the BFF keeps its sessions in memory, so each front end runs one replica and a new revision signs everyone out ([deployment.md](deployment.md)).
- `api` answers from Postgres, and keeps cached data in its cache.

`admin` works the same way on its own hostname, with a BFF of its own: its cookie is for its hostname only, and it names the app `admin`, so the API signs only a product admin in there. A product admin looks into a customer's tenant with the `tenant` header, which the BFF passes on; such a request only reads (D-44). The sample uses file storage only from `dashboard`, whose hostname is `S3_PUBLIC_ENDPOINT`.

## 6. The front ends

Each front end's `src/main.tsx` loads `/config.json` (`src/env.ts`) before it renders. It holds only `PLATFORM_*` and `PUBLIC_*` settings ([configuration.md](configuration.md)). The apps call the API at the relative path `/api` with `src/lib/api-client.ts`. It sends the BFF's cookie and `X-CSRF`, and a `401` ends the session; the BFF adds the token and refreshes it. The build writes `dist/`, which the image serves; hashed files under `/assets/` are cached for a year.
