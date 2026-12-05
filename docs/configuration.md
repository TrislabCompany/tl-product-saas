# Configuration

The settings and secrets the product reads, and how to add one. The same images run in every Environment; only these settings differ.

## 1. What the platform sets

The platform sets environment variables on each app. Locally, the AppHost sets the same names, and `.env` sets them for `docker compose` (copy it from `.env.example`).

| Setting | Apps | Set by | Locally |
| --- | --- | --- | --- |
| `PLATFORM_ENVIRONMENT` | all | The stamp: the Environment's name, such as `dev` | `local` |
| `PLATFORM_STAMP` | all | The stamp: its name, such as `shr-con-dev` | Not set |
| `PLATFORM_PUBLIC_URLS` | all | The platform: each app's public origins as compact JSON, the primary first, such as `{"dashboard":["https://app.example.com"],"admin":["https://admin.example.com"]}`. Required: the API's front-end origins come from it | Not set; `appsettings.Development.json` sets the local origins, and `docker-compose.yml` sets them for Compose |
| `DATABASE_URL` | `api`, `migrator` | The stamp's `postgres`, as a URL such as `postgresql://user:password@host:5432/db?sslmode=require` | The Postgres container, database `trislab_saas`, or a shared Postgres ([local-ports.md](local-ports.md)) |
| `REDIS_URL` | `api`, `migrator` | The stamp's `cache`, as `redis://` or `rediss://user:password@host:port` | The AppHost's Valkey; not set with Compose |
| `MESSAGING_URL` | `api`, `migrator` | The stamp's `messaging`, as `amqp://user:password@host:5672` | Not set |
| `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | `api`, `migrator` | The stamp's `storage`: the internal endpoint, the default hostname, the bucket `storage`, and its keys | The storage container; the public endpoint is the dashboard's address |
| `JWT_SIGNING_KEY` | `api`, `migrator` | The secret `jwt-signing-key` | A local key |
| `HANGFIRE_PASSWORD` | `api` | The secret `hangfire-password` | A local password |
| `SEED_ADMIN_PASSWORD` | `migrator` | The secret `seed-admin-password` | A local password |
| `SMTP_PASSWORD` | `api` | A secret the product adds, `smtp-password`: the password of its Azure Communication Services (ACS) Email resource ([section 6](#6-mail-through-azure-communication-services)) | Not set |
| `SMTP_USERNAME`, `MAIL_FROM` | `api` | `apps[].env` of `api` in `stamp.yaml`: the ACS SMTP user name and the verified sender address | Not set |
| `SMTP_HOST` | `api` | Only to use another SMTP server than ACS | Not set |
| `TURNSTILE_SECRET_KEY` | `api` | The secret `turnstile-secret-key`, for a product with `turnstile: true` ([bot-protection.md](bot-protection.md)) | Cloudflare's test secret that passes every token, in `appsettings.Development.json` |
| `SEED_DEMO` | `migrator`, and as `PUBLIC_DEMO_MODE` on `dashboard` | `apps[].env` in `stamp.yaml` | `true` |
| `PUBLIC_*` | `admin`, `dashboard` | `apps[].env` of the front end in `stamp.yaml` | `PUBLIC_DASHBOARD_URL` on `admin` |
| `API_UPSTREAM`, `STORAGE_UPSTREAM` | `admin`, `dashboard` | Never in a stamp | `http://api:8080` and `http://storage:9000` in `docker-compose.yml`; the AppHost's own |
| `REDIS_URL` | `admin`, `dashboard` | The stamp's `cache`, once it has one: the BFF's sessions and their key ring, shared by every replica | The AppHost's Valkey |
| `Bff__Sso__entra__Authority`, `Bff__Sso__entra__ClientId` | `admin`, `dashboard` | `apps[].env`: the Entra ID tenant's issuer, `https://login.microsoftonline.com/<tenant id>/v2.0`, and the app registration's client id ([section 4b](#4b-single-sign-on)) | Not set: no single sign-on |
| `Bff__Sso__entra__ClientSecret` | `admin`, `dashboard` | A secret the product adds: the app registration's client secret | Not set |
| `Bff__Impersonation__Targets__dashboard__RedeemUrl`, `Bff__Impersonation__Targets__dashboard__App` | `admin` | Derived by `WebPlatformSettings.cs` from `PLATFORM_PUBLIC_URLS`: the dashboard's first https origin plus `/bff/impersonation/redeem`, and `dashboard`. Without them the handoff is closed | `docker-compose.yml` and the AppHost set them for the local ports (`http://localhost`) |
| `Bff__Impersonation__AllowedOrigins__0` | `dashboard` | Derived from `PLATFORM_PUBLIC_URLS`: the admin console's https origins. Empty closes `/bff/impersonation/redeem` (404), and a post from another origin is refused | `docker-compose.yml` and the AppHost set it |
| `SsoOptions__Providers__entra__Authority`, `SsoOptions__Providers__entra__ClientId` | `api` | `apps[].env`: the same issuer and client id, which the API trusts | Not set |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `api`, `migrator` | Not set: the stamp collects the logs from the console | Empty, or the Aspire dashboard ([local-ports.md](local-ports.md#4-logs-traces-and-metrics-the-aspire-dashboard)); the AppHost sets its own |
| `COMPOSE_PROFILES`, `WEB_PORT`, `ADMIN_PORT`, `POSTGRES_PORT`, `ASPIRE_PORT` | `docker compose` only | Never | The profile `own-db` and port block 1 ([local-ports.md](local-ports.md)) |

Secrets arrive as ordinary environment variables too: the platform reads them from the Key Vault. The app never signs in to the Key Vault, and no secret is ever in the repository, an image or `appsettings.json`. `appsettings.Development.json` holds local values for the AppHost run only.

## 2. How the API reads them

`src/Host/App.Api/Platform/PlatformConfiguration.cs` is the one place that knows the platform's setting names. It turns them into the options the building blocks read; everything else reads those options, never an environment variable. The migrator compiles the same file. A service the stamp doesn't declare leaves its setting unset, and the building block falls back to what needs no service:

| Setting | Option | When unset |
| --- | --- | --- |
| `DATABASE_URL` | `DatabaseOptions:ConnectionString`, as an Npgsql connection string | Neither the API nor the migrator starts: Postgres is required |
| `REDIS_URL` | `CachingOptions:Redis` | An in-memory cache in each replica |
| `MESSAGING_URL` | `EventingOptions:Provider` = `RabbitMQ`, and `EventingOptions:RabbitMQ:*` | `InMemory`: events stay inside the replica, with the outbox in Postgres |
| `S3_*` | `Storage:Provider` = `s3`, and `Storage:S3:*` | `local`: files on the replica's disk, lost on restart |
| `JWT_SIGNING_KEY` | `JwtOptions:SigningKey` | The API doesn't start |
| `HANGFIRE_PASSWORD` | `HangfireOptions:Password` | No Hangfire dashboard at `/jobs`; the jobs still run |
| `SEED_ADMIN_PASSWORD` | `Seed:DefaultAdminPassword` | No first product admin account, `admin@root.com` |
| `SMTP_PASSWORD` | `MailOptions:Smtp:Password` | Mail is off: each mail is logged, not sent |
| `SMTP_USERNAME` | `MailOptions:Smtp:UserName` | No sign-in to the SMTP server |
| `MAIL_FROM` | `MailOptions:From` | `no-reply@example.com` from `appsettings.json` |
| `SMTP_HOST` | `MailOptions:Smtp:Host` | `smtp.azurecomm.net`, the ACS SMTP endpoint |
| `TURNSTILE_SECRET_KEY` | `TurnstileOptions:SecretKey` | An endpoint that requires Turnstile refuses every request (503) |
| `SEED_DEMO` | `Seed:Demo` | No demo data |
| `PLATFORM_ENVIRONMENT` | `Platform:Environment`, in `GET /api/health/info` | `local` |
| `PLATFORM_PUBLIC_URLS` | `FrontendOptions:DefaultOrigin`, the dashboard's first origin, where invitations and password resets link to; `FrontendOptions:AllowedOrigins`, every https origin of `dashboard` and `admin`. A `FrontendOptions` value set otherwise wins; a value that isn't such JSON is ignored with a warning in the log | The API doesn't start: `FrontendOptions:DefaultOrigin` is required in every environment, and every origin must be `https` (`http` only for `localhost`) and a host and port only |

**A Redis shared with another app or Environment.** Everything the API writes to Redis (cache entries, the Data Protection key ring, idempotency locks, quota counters, the SignalR channel) is unprefixed by default. When two apps, or two Environments of one product, use the same Redis, set `CachingOptions__KeyPrefix` in `apps[].env` of both the `api` and the `migrator`, with a different value for each app and Environment, such as `my-product:prod`. A `defaultDatabase` index is not enough, because Redis pub/sub ignores it. To turn the prefix on where data already exists, copy the key ring first (`COPY DataProtection-Keys <prefix>:DataProtection-Keys`); without it, sign-in cookies, reset links and the stored webhook signing secrets can't be read. Expect a cold cache after the change.

`SEED_DEMO` seeds the demo tenants `acme` and `globex`, and the account `superadmin@root.com`, all with the public password `Password123!`. Set it only in an Environment with no real data, such as a sandbox's `dev` or a `demo`.

## 2a. Tenancy mode

This host is multi-tenant, in code: `Program.cs` of the API and of the migrator call `AddTrislabTenancy(t => t.UseMultitenant())`, and the API calls `UseTrislabTenancy()`. Many tenants are served from the tenant catalog of the Multitenancy module; the tenant of a request comes from the sign-in claim, the `tenant` header or a query value. Users are global, with a membership per tenant: signing in needs no tenant (the server opens the account's default or only tenant), and code reads the current tenant through `ITenantAccessor`. A single-tenant product starts from `tl-product-webapp` instead, not from a setting here.

## 3. `/config.json`

The browser can't read environment variables, so each front end's image answers `/config.json`. The web app answers it from its settings: every `PLATFORM_*` setting and every setting whose name starts with `PUBLIC_`, and nothing else, plus `PUBLIC_SSO_PROVIDERS`, the names of the single sign-on providers its BFF offers (`src/Host/App.Web/StaticSite.cs`). In `clients/dashboard`:

```json
{"PLATFORM_ENVIRONMENT":"dev","PLATFORM_STAMP":"shr-con-dev","PUBLIC_DEFAULT_TENANT":"","PUBLIC_DEFAULT_LANGUAGE":"","PUBLIC_DEMO_MODE":"true","PUBLIC_INACTIVITY_IDLE_MS":"","PUBLIC_INACTIVITY_WARNING_MS":""}
```

`src/env.ts` loads it once, before the app renders, and gives each unset value its default. Anything in it is public: never give a secret a `PUBLIC_` name. In the Vite dev server, `public/config.json` takes its place.

The API's address isn't in `/config.json`. The apps always call the API at the relative path `/api`.

## 4. The `/api` and `/storage` upstreams

Each front end's web app passes `/api` to the API, through its BFF, and `/storage` to the storage; it reads both addresses in one place, `src/Host/App.Web/WebPlatformSettings.cs`:

| When | `/api` | `/storage` |
| --- | --- | --- |
| `API_UPSTREAM` and `STORAGE_UPSTREAM` are set, as `docker-compose.yml` sets them | `http://api:8080` | `http://storage:9000` |
| Otherwise, in a stamp | `http://ca-${PLATFORM_STAMP}-api` | `http://ca-${PLATFORM_STAMP}-storage:9000` |
| Neither is set | The web app doesn't start | No `/storage`: a 404 |

| Rule | `/api` | `/storage` |
| --- | --- | --- |
| Path | Passed on unchanged: the API serves its routes under `/api` | Passed on unchanged: the bucket is named `storage`, so `/storage/<key>` is the object's path-style address |
| `Host` header | The upstream's name | The page's hostname, unchanged, because it is part of a presigned URL's signature |
| Body | The default size limit; answers streamed, for server-sent events and SignalR (WebSockets too) | No size limit; streamed both ways |

In the Vite dev server, each app passes `/api`, `/bff`, `/storage` and `/config.json` to its web app (`WEB_UPSTREAM`, which the AppHost sets, or `dotnet run --project src/Host/App.Web --launch-profile dashboard`, port 5092, and `--launch-profile admin`, port 5091).

## 4b. Single sign-on

Users sign in to the dashboard, and product admins to the admin console, with their e-mail and password, or with a single sign-on provider: Trislab's Entra ID in the starter. The provider is configuration only; each one is a name, here `entra`, set on both apps:

1. In the Entra admin center, register an app (single tenant) with the redirect URIs `https://<the dashboard's hostname>/bff/sso/entra/callback` and `https://<the admin console's hostname>/bff/sso/entra/callback`, and create a client secret.
2. On `dashboard` and `admin`, set `Bff__Sso__entra__Authority` (`https://login.microsoftonline.com/<tenant id>/v2.0`), `Bff__Sso__entra__ClientId` and the secret `Bff__Sso__entra__ClientSecret`. Each sign-in page then shows "Sign in with Microsoft", and the web app's CSP lets a posted form go to the provider.
3. On `api`, set `SsoOptions__Providers__entra__Authority` and `SsoOptions__Providers__entra__ClientId` to the same values: the API checks the ID token the BFF sends it.

A first sign-in links the provider's account to the user with its verified e-mail address; SSO never creates an account. An account with an authenticator app still gives its code. A failed sign-in comes back to `/login?ssoError=…`. The framework's rules have the detail (tl-framework `.claude/rules/security.md`).

## 5. Add a setting or a secret

**A setting for the API**, such as `FEATURE_X`:

1. Add it to `apps[].env` of `api` in the stamp's `stamp.yaml`, in `tl-cloud-infrastructure` ([deployment.md](deployment.md)).
2. Add a mapping to `PlatformConfiguration.cs`, from `FEATURE_X` to an option, and read the option where it is used.
3. Add it with a local value to `.env.example`, to the `environment` of `migrator` in `docker-compose.yml`, which `api` shares, and to the API's settings in `AppHost.cs`.
4. Add it to `src/Host/App.Api/config-manifest.json` ([section 7](#7-the-settings-manifest)).

**A secret for the API**, such as a key for an outside service:

1. Add its name to `apps[].secrets` of `api` in `stamp.yaml`, such as `mail-api-key`. The app gets it as `MAIL_API_KEY`. An engineer sets the value in the Key Vault through PIM; the platform team tells you when.
2. Map `MAIL_API_KEY` in `PlatformConfiguration.cs`, as above. If the app can't work without it, make the option required, so the host stops at start and names the key (`[Required]` or a validator, [section 7](#7-the-settings-manifest)).
3. Add it to `.env.example` with a harmless local value, never the real one.

**A backing service**, such as a cache: the stamp adds it under `data` ([deployment.md](deployment.md#6-choosing-a-backing-service)), and the app gets its setting, such as `REDIS_URL`, which `PlatformConfiguration.cs` already maps.

**A value for the browser:** name it `PUBLIC_…`, add it to `apps[].env` of the front end in `stamp.yaml`, to `public/config.json`, and to `.env.example`; then read it in `src/env.ts`. No change to the image's build is needed: the web app passes on every `PUBLIC_*` setting.

## 6. Mail through Azure Communication Services

Products send e-mail through Azure Communication Services (ACS) Email in the EU, over SMTP, with the Mailing building block's SMTP sender. The platform gives each product an ACS Email resource with a verified sender domain; the product's stamp passes its SMTP credentials:

- `SMTP_USERNAME` and `MAIL_FROM` in `apps[].env` of `api`: the resource's SMTP user name, and an address on the verified sender domain, such as `DoNotReply@<domain>`;
- `SMTP_PASSWORD` as the secret `smtp-password`.

`appsettings.json` already points at ACS: host `smtp.azurecomm.net`, port 587, STARTTLS. Without `SMTP_PASSWORD`, mail is off and each mail is only logged, which is how the AppHost and Docker Compose run. To test real sending locally, set the three settings as environment variables of your own run, never in a committed file.

## 7. The settings manifest

`src/Host/App.Api/config-manifest.json` lists every setting of the API: its key (sections separated by `:`), the platform variable that sets it (`env`), its type, its default, whether it is `required` or `secret`, who sets it (`setBy`: `platform`, `stamp` or `product`) and in which environments (`local`, `dev`, `test`, `prod`: the names the platform's stamps use; `test` stands for the whole release tier, test, staging, uat, perf and demo), and a one-line description. A setting an options class doesn't read (the log level, the CORS lists, the seed) is `external`. The framework's package `Trislab.Framework.Testing` checks it (D-47); `ConfigManifestTests` runs the checks:

| Check | Fails when |
| --- | --- |
| `OptionsMatchManifest` | An options property has no entry, or an entry (not `external`) has no property |
| `OptionsNotValidatedOnStart` | An options class is registered without `ValidateOnStart()` and a validator |
| `MissingRequiredSettings` | A required setting has no value in a stamp's environment: the stamp's variables over `appsettings.json`, mapped by `PlatformConfiguration.cs` |
| `DevelopmentValuesStayInDevelopment` | A settings file exists for a deployed environment (only `appsettings.Development.json` may), or `appsettings.json` has a value for a secret, for a required setting, or one that differs from the manifest's default |

The rules behind it:

- **Every environment validates.** The packages validate every options class at start, in every environment; the host has no checks of its own. A missing required value stops the host and names the key.
- **Defaults are written once**, in `appsettings.json`, and the manifest repeats each one. A deployed environment is `appsettings.json` plus the stamp's variables; `appsettings.Development.json` holds local values only, such as the dev origins, the demo seed and the local JWT key.
- **A host registers only the options it uses.** The migrator calls `AddTrislabPlatform(o => o.EnableFrontendOrigins = false)`: it builds no link to a front end, so it needs no origin.
- **Required today** (no default, no start without them): `DATABASE_URL`, `JWT_SIGNING_KEY` and `PLATFORM_PUBLIC_URLS` (for `FrontendOptions:DefaultOrigin`).
- The manifest holds no secret value, only the names.
