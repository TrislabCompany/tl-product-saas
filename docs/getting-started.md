# Getting started

How to run the product on your machine, and how to run the tests.

## 1. What you need

| Tool | Version | For |
| --- | --- | --- |
| Docker, with Compose | Any current version | The backing services, the whole product with `docker compose`, and the integration tests' containers |
| .NET SDK | The version in `global.json` | The AppHost, the API, the migrator and the tests |
| Node.js | 26 LTS, with npm | The two front ends |

Docker alone is enough to run the product with `docker compose`. The SDK and Node are needed to work on the code and to run the tests.

## 2. The packages token

The Trislab packages (the framework's NuGet packages and `@trislabcompany/framework-ui`) are on GitHub Packages, which asks for a token even to read them. Create a personal access token (classic) with the scope `read:packages`, and set it before any restore, build, `npm install` or `docker compose`:

```sh
export PACKAGES_TOKEN=<the token>        # PowerShell: $env:PACKAGES_TOKEN = '<the token>'
```

`nuget.config` and each client's `.npmrc` read it. You also need read access to the framework's packages as a member of the organization. [packages.md](packages.md) says how the packages are used.

### Packages access (for an organization owner)

The packages are owned by `tl-framework`. `ci / ci` and the image builds read them with the organisation secret `PACKAGES_READ_TOKEN` (a classic token with only `read:packages`), so an organization owner gives this repository that secret. Without it they fall back to the workflow's token, which can read a package only when the package lists this repository under *Manage Actions access*. If a restore fails in CI with 401 or 403 on `nuget.pkg.github.com` or `npm.pkg.github.com`, the secret is missing or its token has expired.

## 3. Run everything with the AppHost

This is the everyday local run. Install the front ends' packages once, then start the AppHost:

```sh
npm --prefix clients/admin install
npm --prefix clients/dashboard install
dotnet run --project src/Host/App.AppHost
```

The AppHost (`src/Host/App.AppHost/AppHost.cs`) starts the same backing services as a dev stamp and the product on top of them, and opens the Aspire dashboard with the logs and traces of each:

| Resource | What it is | On your machine |
| --- | --- | --- |
| `postgres` | Postgres 17, with pgAdmin | `20110`; pgAdmin <http://localhost:20113> |
| `redis` | Valkey, the Redis-compatible cache, with RedisInsight | `20111`; RedisInsight <http://localhost:20114> |
| `storage` | rustfs, the S3-compatible storage of a dev stamp | <http://localhost:20112> |
| `app-db-migrator` | Applies the migrations, the seed data and the demo data, then exits. The API starts only once it has finished | None |
| `app-api` | The API | <https://localhost:20103>, with the API reference at `/scalar` |
| `app-admin-web` | The admin console's web app, its BFF | <http://localhost:20105> |
| `app-admin` | The product admin console, with the Vite dev server, which passes its calls to the web app | <http://localhost:20107> |
| `app-dashboard-web` | The dashboard's web app, its BFF: the session, `/api`, `/storage` and `/config.json` | <http://localhost:20104> |
| `app-dashboard` | The tenant app, with the Vite dev server, which passes `/api`, `/bff`, `/storage` and `/config.json` to the web app | <http://localhost:20106> |

The AppHost sets the platform's setting names (`DATABASE_URL`, `REDIS_URL`, `S3_*`, …) with local values, as a stamp does, so the API reads its configuration the one way it does everywhere ([configuration.md](configuration.md)). Each app's dev server passes its calls to its web app, as in the image, so the browser holds only the BFF's cookie here too. The API's reference is at <https://localhost:20103/scalar>. The ports are those of `ports.json`, and the containers and volumes are named after the product, the compose project's `name:` ([local-ports.md](local-ports.md)); the Aspire dashboard is at <https://localhost:20116>.

## 4. Run everything with Docker Compose

Without the .NET SDK, run the four images instead. This builds them from their Dockerfiles, as the pipeline does, and starts them with Postgres and storage, like a dev stamp; there is no cache, so the API runs on its in-memory cache:

```sh
cp .env.example .env
docker compose up --build
```

The services are named like the apps in `platform.yaml` and the stamp's container services:

| Service | What it is | Port on your machine |
| --- | --- | --- |
| `postgres` | Postgres 17, the same image as a dev stamp, with the profile `own-db` | `20122` (`POSTGRES_PORT`) |
| `storage` | rustfs, the same image as a dev stamp | None: reach it through a front end's `/storage` |
| `migrator` | Creates the bucket `storage`, applies the migrations, the seed data and the demo data, then exits. `api` starts only once it has finished | None |
| `api` | The API, at `http://api:8080` inside Compose | None: reach it through a front end's `/api` |
| `admin` | The web app with the product admin console: its BFF passes `/api` to `api`, and it passes `/storage` to `storage` | <http://localhost:20101> (`ADMIN_PORT`) |
| `dashboard` | The web app with the tenant app: its BFF passes `/api` to `api`, and it passes `/storage` to `storage` | <http://localhost:20100> (`WEB_PORT`) |
| `aspire-dashboard` | Logs, traces and metrics, with the profile `aspire` | <http://localhost:20115> (`ASPIRE_PORT`) |

To run several products side by side, or on a Postgres that already runs, each product has its own ports, database and compose project: [local-ports.md](local-ports.md).

The API answers `GET /api/health/info` without sign-in. Call it through a front end, to see that its `/api` proxy reaches the API:

```sh
curl http://localhost:20100/api/health/info
# {"name":"App.Api","version":"0.1.0","environment":"local"}
```

Stop the product with `docker compose down`. Add `-v` to delete the database and the files too; the migrator builds them again on the next start. With a shared Postgres, `-v` deletes nothing there: drop the database `trislab_saas` yourself.

## 5. Sign in

Both runs seed the demo data (`SEED_DEMO=true`):

| Account | Tenant | Password | Where |
| --- | --- | --- | --- |
| `saas@trislab.com`, the product admin | `root` | `123qweASD1qasw2#ED`: the demo seed sets it; without `SEED_DEMO`, `SEED_ADMIN_PASSWORD` | admin |
| `admin@trislab.com`, `user@trislab.com` and the other demo users of `trislab`, each named for their role (`manager@`, `support@`, `developer@`, …); `admin@example.com` and `user@example.com` | `trislab`, `example` | `123qweASD1qasw2#ED` | dashboard, also through its demo sign-in |

Sign in with the e-mail and password only. Users are global: the server opens the account's tenant, and an account in several tenants with no default picks one after the password (and switches from the profile menu). A product admin always opens `root`, in the admin app only.

New users are invited, never created with a password: an administrator sends an invitation from the users page, and its owner accepts the e-mailed link (`/accept-invitation` in the dashboard), choosing their own password.

The demo password is public: it is in the dashboard's code. That is why `SEED_DEMO` is only ever true where there is no real data.

## 6. Run the tests

```sh
node scripts/affected-tests.mjs             # the tests this branch affects, compared with origin/main
node scripts/affected-tests.mjs --dry-run   # only which parts, and why
node scripts/affected-tests.mjs --all       # everything
```

The script has these parts, and runs the ones the changed paths need, by the rules at the top of the script:

| Part | Runs | For a change to |
| --- | --- | --- |
| `api` | `dotnet test src/App.slnx` | `src/`, `global.json`, `nuget.config` |
| `contract` | `node scripts/api-contract.mjs --check`: the committed OpenAPI document and the apps' generated types match the API | `src/`, `clients/openapi/`, `clients/<app>/src/api/generated/`, the apps' `package.json` |
| `admin`, `dashboard` | `bash scripts/test-clients.sh <app>`: the app's lint and its Playwright tests, with the API mocked | `clients/<app>/` |
| `smoke` | `bash scripts/smoke-test.sh` | `src/`, `global.json`, `nuget.config` |

Documentation runs no part. A path no rule knows runs every part, so a new folder is tested until it gets its rule; a product adds its own folders there. Docker must run for `api` and `smoke`: the integration tests and the smoke test start their own throw-away containers.

`ci / ci` runs the same script. On a PR it runs the parts the PR affects, after the template manifest check; a PR that changes only documentation runs no test, only the Markdown lint and the manifest check. A push to `main`, the merge, runs everything, and a failure there opens the issue "main is failing: ci / ci".

The .NET tests:

| Tests | Where | What they check |
| --- | --- | --- |
| Architecture tests | `src/Tests/Architecture.Tests` | The module boundaries and conventions ([modules.md](modules.md)) |
| Unit tests | `src/Tests/<Module>.Tests`, `Framework.Tests`, `Caching.Tests`, `Generic.Tests` | Each module and building block without a database |
| Integration tests | `src/Tests/Integration.Tests`, `Integration.Middleware.Tests` | The API's endpoints against a real Postgres 17 and the S3-compatible storage of a stamp, the platform's probes, and the mapping of the platform's settings |

`ci / ci` also builds the four images, scans them with Trivy and checks `platform.yaml`. It doesn't build the front ends on their own: their images do that. Before a PR that changes a front end, build it:

```sh
npm --prefix clients/dashboard run build
npm --prefix clients/dashboard run lint
```

`clients/*/tests` hold Playwright tests against mocked API responses: `npm --prefix clients/admin run test:e2e`.

To build one image yourself, as the pipeline does:

```sh
docker build -f src/Host/App.Api/Dockerfile .
docker build -f clients/dashboard/Dockerfile clients/dashboard
```

## 7. Vulnerable dependencies

Every restore audits every NuGet package, direct and transitive, against the known advisories (`NuGetAuditMode` `all` in `src/Directory.Build.props`). A finding stays a warning, so an advisory published today doesn't fail a PR that changes something else. The daily `audit` workflow checks the NuGet and npm packages, and fails on an advisory of moderate severity or higher. A failure opens the issue "main is failing: audit". Fix it in its own PR, or accept the advisory in `.audit-accepted` with a reason and an expiry date.
