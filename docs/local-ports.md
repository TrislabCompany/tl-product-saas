# Local ports and a shared Postgres

How many products run on one machine at the same time with `docker compose`, without a clash of ports, databases or volumes. The same rules hold in `tl-product-webapp`.

## 1. What each product has of its own

| What | Where it is set | The starter's value |
| --- | --- | --- |
| The product's name: its compose project, and its AppHost's containers and volumes | `name:` in `docker-compose.yml` | `tl-product-saas` |
| The database `trislab_<slug>` | `POSTGRES_DB` and `DATABASE_URL` in `.env`; the AppHost derives it from the name | `trislab_saas` |
| A port block: every port on your machine | `ports.json` at the repository root | The starter's block |

`init-repo-setup` writes all of them from the product's id and port block (`-Name`, `-Slug`, `-PortBlock`). Copy `.env.example` to `.env` again after it changes.

## 2. The ports

Block `n` owns the ports `20000 + 100n` to `20099 + 100n` on `127.0.0.1`, and a service has the same position in every block. A product's block is named by its hand-off plan; blocks 0 and 1 are the starters'. `ports.json` holds the block and its ports. Configuration that can read it does (the AppHost, Vite, Playwright); the rest repeats the numbers, and `node scripts/ports.mjs` fails when one differs or when any other port is fixed. The precheck runs it, and so does `ci / ci` on every push to `main` and on a pull request that changes configuration; a pull request of only documentation runs it only in the precheck. `node scripts/ports.mjs --block <n>` moves all of them.

| Service | Key | Port | Set in |
| --- | --- | --- | --- |
| The app (dashboard), Docker Compose | `app` | 20100 | `WEB_PORT` in `.env.example` and `docker-compose.yml`; `S3_PUBLIC_ENDPOINT`, `PUBLIC_DASHBOARD_URL` |
| The admin console, Docker Compose | `admin` | 20101 | `ADMIN_PORT` in `.env.example` and `docker-compose.yml` |
| Aspire dashboard, Docker Compose | `aspire` | 20115 | `ASPIRE_PORT` in `.env.example` and `docker-compose.yml` |
| Postgres, Docker Compose | `postgres` | 20122 | `POSTGRES_PORT` in `.env.example` and `docker-compose.yml` |
| API, AppHost, `dotnet run` or VS Code | `api` | 20102 | `App.Api/Properties/launchSettings.json`, `.vscode/launch.json` |
| API over HTTPS | `api_https` | 20103 | `App.Api/Properties/launchSettings.json`, `appsettings.Development.json`, the `.http` files |
| The app's web host (BFF) | `app_bff` | 20104 | `App.Web/Properties/launchSettings.json` |
| The admin console's web host (BFF) | `admin_bff` | 20105 | `App.Web/Properties/launchSettings.json` |
| The app's Vite dev server | `app_dev` | 20106 | `clients/dashboard/vite.config.ts` and the AppHost read `ports.json`; the API's origins, the admin's `config.json` and `env.ts` |
| The admin console's Vite dev server | `admin_dev` | 20107 | `clients/admin/vite.config.ts` and the AppHost read `ports.json`; the API's origins |
| The app's built files, browser tests | `app_preview` | 20108 | `vite.config.ts` and `playwright.config.ts` read `ports.json`; `E2E_PORT` overrides |
| The admin console's built files, browser tests | `admin_preview` | 20109 | The same, in `clients/admin` |
| Postgres, AppHost | `apphost_postgres` | 20110 | `AppHost.cs` reads `ports.json` |
| Valkey cache, AppHost | `cache` | 20111 | `AppHost.cs` reads `ports.json` |
| File storage, AppHost | `storage` | 20112 | `AppHost.cs` reads `ports.json`; `STORAGE_UPSTREAM` in `App.Web/Properties/launchSettings.json` |
| pgAdmin, AppHost | `pgadmin` | 20113 | `AppHost.cs` reads `ports.json` |
| RedisInsight, AppHost | `redisinsight` | 20114 | `AppHost.cs` reads `ports.json` |
| AppHost dashboard over HTTPS | `apphost_https` | 20116 | `App.AppHost/Properties/launchSettings.json` |
| AppHost dashboard | `apphost_http` | 20117 | `App.AppHost/Properties/launchSettings.json` |
| AppHost telemetry intake | `apphost_otlp` | 20118 | `App.AppHost/Properties/launchSettings.json`; the API's OTLP endpoint in `appsettings.Development.json` |
| AppHost MCP endpoint | `apphost_mcp` | 20119 | `App.AppHost/Properties/launchSettings.json` |
| AppHost resource service | `apphost_resources` | 20120 | `App.AppHost/Properties/launchSettings.json` |
| The dashboard's UI prototype, while there is one | `app_prototype` | 20126 | `clients/dashboard-prototype` reads `ports.json` ([packages.md](packages.md#the-ui-prototype-tool)) |

The smoke test and the integration tests take random free ports. Ports inside containers don't change. Two checkouts of one product share its block, so one runs the app at a time.

The AppHost names its containers `<name>-postgres`, `<name>-redis`, `<name>-storage`, `<name>-pgadmin` and `<name>-redis-insight`, and its volumes `<name>-postgres-data`, `<name>-redis-data` and `<name>-storage-data`. Its containers carry the compose project label, so Docker Desktop shows one group per product; `docker compose down` leaves them. The AppHost of an earlier version named them `app-*`: those volumes are not migrated and stay until you delete them, and its containers can be removed.

## 3. Its own Postgres or a shared one

`COMPOSE_PROFILES` in `.env` chooses:

| `COMPOSE_PROFILES` | Postgres | `DATABASE_URL` |
| --- | --- | --- |
| `own-db` (the default) | This product's own container, with its own volume, on `POSTGRES_PORT` | `postgresql://app:app@postgres:5432/trislab_<slug>` |
| Empty, or without `own-db` | One that already runs on your machine, shared by many products | `postgresql://<user>:<password>@host.docker.internal:5432/trislab_<slug>` |

With a shared Postgres, the migrator creates the product's database when it is missing, through the server's `postgres` database, so the user in `DATABASE_URL` needs the right to create a database (`CREATEDB`). Each product keeps its own database, so products never see each other's data. In a stamp the platform creates the database, and the migrator never does. The storage container and its volume stay the product's own.

## 4. Logs, traces and metrics: the Aspire dashboard

Add `aspire` to the profiles in `.env` and send the telemetry to it:

```sh
COMPOSE_PROFILES=own-db,aspire
OTEL_EXPORTER_OTLP_ENDPOINT=http://aspire-dashboard:18889
```

Then open `http://localhost:<ASPIRE_PORT>`. `api` and `migrator` send their logs, traces and metrics by OTLP; the framework turns the export on when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. The dashboard is bound to `127.0.0.1` and has no sign-in, so it is for your machine only. With `OTEL_EXPORTER_OTLP_ENDPOINT` empty nothing is exported, and the logs are in `docker compose logs`. The AppHost opens its own Aspire dashboard.
