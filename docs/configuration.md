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
| `COMPOSE_PROFILES`, `WEB_PORT`, `ADMIN_PORT`, `POSTGRES_PORT`, `ASPIRE_PORT` | `docker compose` only | Never | The profile `own-db` and the ports of `ports.json` ([local-ports.md](local-ports.md)) |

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
| `SEED_ADMIN_PASSWORD` | `Seed:DefaultAdminPassword` | No first product admin account, `saas@trislab.com` |
| `SMTP_PASSWORD` | `MailOptions:Smtp:Password` | Mail is off: each mail is logged, not sent |
| `SMTP_USERNAME` | `MailOptions:Smtp:UserName` | No sign-in to the SMTP server |
| `MAIL_FROM` | `MailOptions:From` | `no-reply@example.com` from `appsettings.json` |
| `SMTP_HOST` | `MailOptions:Smtp:Host` | `smtp.azurecomm.net`, the ACS SMTP endpoint |
| `TURNSTILE_SECRET_KEY` | `TurnstileOptions:SecretKey` | An endpoint that requires Turnstile refuses every request (503) |
| `SEED_DEMO` | `Seed:Demo` | No demo data |
| `PLATFORM_ENVIRONMENT` | `Platform:Environment`, in `GET /api/health/info` | `local` |
| `PLATFORM_PUBLIC_URLS` | `FrontendOptions:DefaultOrigin`, the dashboard's first origin, where invitations and password resets link to; `FrontendOptions:AllowedOrigins`, every https origin of `dashboard` and `admin`. A `FrontendOptions` value set otherwise wins; a value that isn't such JSON is ignored with a warning in the log | The API doesn't start: `FrontendOptions:DefaultOrigin` is required in every environment, and every origin must be `https` (`http` only for `localhost`) and a host and port only |

**A Redis shared with another app or Environment.** Everything the API writes to Redis (cache entries, the Data Protection key ring, idempotency locks, quota counters, the SignalR channel) is unprefixed by default. When two apps, or two Environments of one product, use the same Redis, set `CachingOptions__KeyPrefix` in `apps[].env` of both the `api` and the `migrator`, with a different value for each app and Environment, such as `my-product:prod`. A `defaultDatabase` index is not enough, because Redis pub/sub ignores it. To turn the prefix on where data already exists, copy the key ring first (`COPY DataProtection-Keys <prefix>:DataProtection-Keys`); without it, sign-in cookies, reset links and the stored webhook signing secrets can't be read. Expect a cold cache after the change.

`SEED_DEMO` seeds the demo tenants `trislab` and `example`, all with the public password `123qweASD1qasw2#ED`, and sets the same password for the product admin `saas@trislab.com`. Set it only in an Environment with no real data, such as a sandbox's `dev` or a `demo`.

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
4. Add it to `src/Host/App.Api/config-manifest.json` with a one-line description ([section 7](#7-the-settings-manifest)), then regenerate the table with `UPDATE_CONFIG_DOCS=1 dotnet test src/Tests/Integration.Tests --filter ConfigManifestTests`.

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
| `DocsTableMatchesManifest` | The generated table below (between the `api` markers) differs from the manifest |
| `SettingsHaveDescriptions` | A setting has no description |

The rules behind it:

- **Every environment validates.** The packages validate every options class at start, in every environment; the host has no checks of its own. A missing required value stops the host and names the key.
- **Defaults are written once**, in `appsettings.json`, and the manifest repeats each one. A deployed environment is `appsettings.json` plus the stamp's variables; `appsettings.Development.json` holds local values only, such as the dev origins, the demo seed and the local JWT key.
- **A host registers only the options it uses.** The migrator calls `AddTrislabPlatform(o => o.EnableFrontendOrigins = false)`: it builds no link to a front end, so it needs no origin.
- **Required today** (no default, no start without them): `DATABASE_URL`, `JWT_SIGNING_KEY` and `PLATFORM_PUBLIC_URLS` (for `FrontendOptions:DefaultOrigin`).
- The manifest holds no secret value, only the names.

### Every setting of the API

The table is generated from `src/Host/App.Api/config-manifest.json`; never edit it by hand. Change the manifest (every setting needs a description), then run `UPDATE_CONFIG_DOCS=1 dotnet test src/Tests/Integration.Tests --filter ConfigManifestTests` to rewrite it. `ConfigManifestTests` fails when the table and the manifest differ.

<!-- config-manifest:start api -->
| Key | Variable | Type | Default | Set by | Environments | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `AllowedHosts` | - | string | `*` | product | local, dev, test, prod | The host filter of ASP.NET Core. |
| `Billing:DefaultPlanKey` | - | string | `free` | product | local, dev, test, prod | The plan key a new tenant starts on. |
| `Billing:ExpiryNotificationLeadDays` | - | int | `7` | product | local, dev, test, prod | How many days before a plan expires the daily scan starts sending expiry reminders. |
| `Billing:GracePeriodDays` | - | int | `7` | product | local, dev, test, prod | How many days a tenant keeps access after its plan has expired. |
| `CachingOptions:DefaultExpiration` | - | duration | `01:00:00` | product | local, dev, test, prod | How long a cache entry lives when the caller sets no expiration. |
| `CachingOptions:DefaultLocalCacheExpiration` | - | duration | `00:02:00` | product | local, dev, test, prod | How long an entry stays in the per-replica memory layer before it is read from Redis again. |
| `CachingOptions:EnableSsl` | - | bool | - | product | local, dev, test, prod | Whether the connection to Redis uses TLS; unset keeps the connection string's own setting. |
| `CachingOptions:KeyPrefix` | - | string | - | product | local, dev, test, prod | A prefix for every key written to Redis (cache, Data Protection keys, locks, quota counters, the SignalR backplane), to share one Redis between apps or environments; changing it on a running app moves the Data Protection key ring. |
| `CachingOptions:MaximumKeyLength` | - | int | `1024` | product | local, dev, test, prod | The longest cache key accepted, in characters. |
| `CachingOptions:MaximumPayloadBytes` | - | int | `1048576` | product | local, dev, test, prod | The largest value a cache entry may hold, in bytes. |
| `CachingOptions:Redis` | `REDIS_URL` | string (secret) | - | platform | local, dev, test, prod | The Redis connection; empty means an in-memory cache in each replica. |
| `CorsOptions:AllowAll` | - | bool | `false` | product | local, dev, test, prod | Allows every origin, method and header; for local development only. |
| `CorsOptions:AllowedHeaders` | - | string[] | - | product | local, dev, test, prod | The request headers a browser may send in a cross-origin call; appsettings.json lists the starter's headers. |
| `CorsOptions:AllowedMethods` | - | string[] | - | product | local, dev, test, prod | The HTTP methods a browser may use in a cross-origin call; appsettings.json allows GET, POST, PUT, PATCH and DELETE. |
| `CorsOptions:AllowedOrigins` | - | string[] | - | product | local, dev, test, prod | The origins a browser may call the API from. |
| `DatabaseOptions:ConnectionString` | `DATABASE_URL` | string (secret) | required | platform | local, dev, test, prod | The Postgres connection string; the platform's DATABASE_URL, converted. |
| `DatabaseOptions:Provider` | - | string | `POSTGRESQL` | product | local, dev, test, prod | The database engine; PostgreSQL is the one the platform provides. |
| `EventingOptions:EnableInbox` | - | bool | `true` | product | local, dev, test, prod | Whether the inbox records handled events so a redelivered event runs once. |
| `EventingOptions:OutboxBatchSize` | - | int | `100` | product | local, dev, test, prod | How many outbox rows one dispatch run publishes. |
| `EventingOptions:OutboxClaimLeaseSeconds` | - | int | `300` | product | local, dev, test, prod | How long a replica holds the rows it claimed before another replica may claim them again. |
| `EventingOptions:OutboxDispatchIntervalSeconds` | - | int | `10` | product | local, dev, test, prod | How often the outbox dispatcher looks for events to publish, in seconds. |
| `EventingOptions:OutboxMaxRetries` | - | int | `5` | product | local, dev, test, prod | How many times a failed publish is retried before the event is parked as failed. |
| `EventingOptions:OutboxRetryBaseDelaySeconds` | - | int | `30` | product | local, dev, test, prod | The first wait before a retry, in seconds; later retries wait longer. |
| `EventingOptions:OutboxRetryMaxDelaySeconds` | - | int | `3600` | product | local, dev, test, prod | The longest wait between two retries, in seconds. |
| `EventingOptions:Provider` | `MESSAGING_URL` | string | `InMemory` | platform | local, dev, test, prod | The message transport: InMemory inside the replica, or RabbitMQ when the stamp has messaging. |
| `EventingOptions:RabbitMQ:Host` | `MESSAGING_URL` | string | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:RabbitMQ:Password` | `MESSAGING_URL` | string (secret) | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:RabbitMQ:Port` | `MESSAGING_URL` | int | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:RabbitMQ:UseSsl` | `MESSAGING_URL` | bool | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:RabbitMQ:UserName` | `MESSAGING_URL` | string | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:RabbitMQ:VirtualHost` | `MESSAGING_URL` | string | - | platform | local, dev, test, prod | Set from the platform's MESSAGING_URL when it is set. |
| `EventingOptions:UseHostedServiceDispatcher` | - | bool | `true` | product | local, dev, test, prod | Whether the API itself runs the outbox dispatcher as a background service. |
| `Files:Categories` | - | object | - | product | local, dev, test, prod | The file categories the module accepts, each with its allowed extensions and size cap. |
| `Files:DownloadUrlTtlMinutes` | - | int | `60` | product | local, dev, test, prod | How long a signed download link stays valid, in minutes. |
| `Files:LegacyKeyMigrationBatchSize` | - | int | `100` | product | local, dev, test, prod | How many rows each page of the legacy public-key migration job handles. |
| `Files:OrphanRetentionMinutes` | - | int | `60` | product | local, dev, test, prod | How long an upload that was never completed is kept before the purge job deletes it, in minutes. |
| `Files:SoftDeleteRetentionDays` | - | int | `30` | product | local, dev, test, prod | How many days a deleted file is kept before it is removed for good. |
| `Files:UploadUrlTtlMinutes` | - | int | `15` | product | local, dev, test, prod | How long a signed upload link stays valid, in minutes. |
| `FrontendOptions:AllowedOrigins` | `PLATFORM_PUBLIC_URLS` | string[] | - | platform | local, dev, test, prod | The origins of both front ends: the pages a self-service request may come from. |
| `FrontendOptions:DefaultOrigin` | `PLATFORM_PUBLIC_URLS` | string | required | platform | local, dev, test, prod | The dashboard's origin, where invitation and password-reset links go. |
| `HangfireOptions:Password` | `HANGFIRE_PASSWORD` | string (secret) | - | stamp | local, dev, test, prod | The password of the jobs dashboard; unset means no dashboard. |
| `HangfireOptions:Route` | - | string | `/jobs` | product | local, dev, test, prod | The path of the job dashboard. |
| `HangfireOptions:UserName` | - | string | `admin` | product | local, dev, test, prod | The user name that signs in to the job dashboard. |
| `IdempotencyOptions:DefaultTtl` | - | duration | `1.00:00:00` | product | local, dev, test, prod | How long the stored answer of an idempotent request is kept. |
| `IdempotencyOptions:HeaderName` | - | string | `Idempotency-Key` | product | local, dev, test, prod | The request header that carries the idempotency key. |
| `IdempotencyOptions:MaxKeyLength` | - | int | `128` | product | local, dev, test, prod | The longest idempotency key accepted, in characters. |
| `IdempotencyOptions:ReservationTtl` | - | duration | `00:01:00` | product | local, dev, test, prod | How long a key is reserved while its first request is still running. |
| `Identity:Invitations:LifetimeHours` | - | int | `168` | product | local, dev, test, prod | How many hours an invitation link stays valid. |
| `Identity:SelfRegistration:MinimumResponseTime` | - | duration | `00:00:01` | product | local, dev, test, prod | The least time a sign-up or password-reset request takes, so timing does not reveal whether an address has an account. |
| `JwtOptions:AccessTokenMinutes` | - | int | `60` | product | local, dev, test, prod | How long an access token lives, in minutes. |
| `JwtOptions:Algorithm` | - | string | `HS256` | product | local, dev, test, prod | The algorithm that signs tokens. |
| `JwtOptions:Audience` | - | string | `tl.clients` | product | local, dev, test, prod | The audience claim of the tokens the API issues and accepts. |
| `JwtOptions:Issuer` | - | string | `tl.local` | product | local, dev, test, prod | The issuer claim of the tokens the API issues and accepts. |
| `JwtOptions:KeyId` | - | string | - | product | local, dev, test, prod | The id of the current signing key, so tokens can name the key that signed them; required for RS256. |
| `JwtOptions:PreviousKeys` | - | object (secret) | - | product | local, dev, test, prod | Earlier signing keys that still verify tokens while the key is rotated; secret. |
| `JwtOptions:RefreshTokenDays` | - | int | `7` | product | local, dev, test, prod | How many days a refresh token lives. |
| `JwtOptions:SigningKey` | `JWT_SIGNING_KEY` | string (secret) | required | stamp | local, dev, test, prod | The key that signs access tokens: at least 32 characters for HS256, a PEM private key for RS256. |
| `Logging:LogLevel:Default` | - | string | `Information` | product | local, dev, test, prod | The default log level of the framework's logging. |
| `MailOptions:DisplayName` | - | string | `App` | product | local, dev, test, prod | The sender name shown on outgoing mail. |
| `MailOptions:From` | `MAIL_FROM` | string | `no-reply@example.com` | stamp | local, dev, test, prod | The sender address of outgoing mail; it must be on the verified sender domain. |
| `MailOptions:SendGrid:ApiKey` | - | string (secret) | - | product | local, dev, test, prod | The SendGrid API key; secret, used only when SendGrid is turned on. |
| `MailOptions:SendGrid:DisplayName` | - | string | `App` | product | local, dev, test, prod | The sender name when mail goes through SendGrid. |
| `MailOptions:SendGrid:From` | - | string | `no-reply@example.com` | product | local, dev, test, prod | The sender address when mail goes through SendGrid. |
| `MailOptions:Smtp:Host` | `SMTP_HOST` | string | `smtp.azurecomm.net` | stamp | local, dev, test, prod | The SMTP server that sends mail; the Azure Communication Services endpoint by default. |
| `MailOptions:Smtp:Password` | `SMTP_PASSWORD` | string (secret) | - | stamp | local, dev, test, prod | The SMTP password; unset means mail is logged, not sent. |
| `MailOptions:Smtp:Port` | - | int | `587` | product | local, dev, test, prod | The SMTP server's port. |
| `MailOptions:Smtp:Security` | - | string | - | product | local, dev, test, prod | How the SMTP connection is secured, such as StartTls; empty uses the default. |
| `MailOptions:Smtp:UserName` | `SMTP_USERNAME` | string | - | stamp | local, dev, test, prod | The SMTP user name; with no password, mail is logged and not sent. |
| `MailOptions:UseSendGrid` | - | bool | `false` | product | local, dev, test, prod | Sends mail through SendGrid instead of SMTP. |
| `OpenApiOptions:Contact:Email` | - | string | - | product | local, dev, test, prod | The contact e-mail shown in the API document. |
| `OpenApiOptions:Contact:Name` | - | string | - | product | local, dev, test, prod | The contact name shown in the API document. |
| `OpenApiOptions:Contact:Url` | - | url | - | product | local, dev, test, prod | The contact address shown in the API document. |
| `OpenApiOptions:Description` | - | string | `The API of the app, a modular monolith built on tl-framework.` | product | local, dev, test, prod | The description shown at the top of the API document. |
| `OpenApiOptions:License:Name` | - | string | `MIT License` | product | local, dev, test, prod | The license name shown in the API document. |
| `OpenApiOptions:License:Url` | - | url | `https://opensource.org/licenses/MIT` | product | local, dev, test, prod | The license address shown in the API document. |
| `OpenApiOptions:Title` | - | string | `App API` | product | local, dev, test, prod | The title shown in the API document. |
| `OpenApiOptions:Version` | - | string | `v1` | product | local, dev, test, prod | The version label shown in the API document. |
| `OpenApiOptions:Versions` | - | string[] | - | product | local, dev, test, prod | The API versions that get their own document. |
| `OpenTelemetryOptions:Data:FilterEfStatements` | - | bool | `true` | product | local, dev, test, prod | Leaves the SQL text of database calls out of traces. |
| `OpenTelemetryOptions:Data:FilterRedisCommands` | - | bool | `true` | product | local, dev, test, prod | Leaves the Redis commands out of traces. |
| `OpenTelemetryOptions:Enabled` | - | bool | `true` | product | local, dev, test, prod | Turns telemetry (traces and metrics) on or off. |
| `OpenTelemetryOptions:Exporter:Otlp:Enabled` | - | bool | `false` | product | local, dev, test, prod | Sends telemetry to an OTLP collector. |
| `OpenTelemetryOptions:Exporter:Otlp:Endpoint` | - | string | - | product | local, dev, test, prod | The address of the OTLP collector. |
| `OpenTelemetryOptions:Exporter:Otlp:Protocol` | - | string | `grpc` | product | local, dev, test, prod | The OTLP transport, grpc or http/protobuf. |
| `OpenTelemetryOptions:Http:Histograms:BucketBoundaries` | - | double[] | - | product | local, dev, test, prod | The bucket limits, in seconds, of the request duration histogram; empty uses the defaults. |
| `OpenTelemetryOptions:Http:Histograms:Enabled` | - | bool | `true` | product | local, dev, test, prod | Records a histogram of request durations. |
| `OpenTelemetryOptions:Jobs:Enabled` | - | bool | `true` | product | local, dev, test, prod | Traces and counts background jobs. |
| `OpenTelemetryOptions:Mediator:Enabled` | - | bool | `true` | product | local, dev, test, prod | Traces commands, queries and events handled by the mediator. |
| `OpenTelemetryOptions:Metrics:Enabled` | - | bool | `true` | product | local, dev, test, prod | Turns metrics on or off. |
| `OpenTelemetryOptions:Metrics:MeterNames` | - | string[] | - | product | local, dev, test, prod | Extra meters, by name, that are exported with the metrics. |
| `OpenTelemetryOptions:Tracing:Enabled` | - | bool | `true` | product | local, dev, test, prod | Turns traces on or off. |
| `OriginOptions:OriginUrl` | - | url | - | product | local, dev, test, prod | The public address of the app that the API uses to build absolute links. |
| `PartiesOptions:AllowOrganizations` | - | bool | `true` | product | local, dev, test, prod | Whether the Parties module accepts legal persons (organizations); at least one of persons and organizations must be on. |
| `PartiesOptions:AllowPersons` | - | bool | `true` | product | local, dev, test, prod | Whether the Parties module accepts natural persons; at least one of persons and organizations must be on. |
| `PartiesOptions:MarketingFieldsEnabled` | - | bool | `false` | product | local, dev, test, prod | Whether the Parties module keeps the marketing status of a party; the marketing endpoint answers 422 while it is off. |
| `PasswordPolicy:EnforcePasswordExpiry` | - | bool | `true` | product | local, dev, test, prod | Makes passwords expire after the number of days set below. |
| `PasswordPolicy:PasswordExpiryDays` | - | int | `90` | product | local, dev, test, prod | How many days a password stays valid. |
| `PasswordPolicy:PasswordExpiryWarningDays` | - | int | `14` | product | local, dev, test, prod | How many days before expiry the user is warned to change the password. |
| `PasswordPolicy:PasswordHistoryCount` | - | int | `5` | product | local, dev, test, prod | How many earlier passwords a user may not reuse. |
| `PermissionSyncOptions:RemoveRevoked` | - | bool | `true` | product | local, dev, test, prod | Removes permissions that no module declares any more from the built-in roles; missing ones are always added. |
| `Platform:Environment` | `PLATFORM_ENVIRONMENT` | string | `local` | platform | local, dev, test, prod | The environment's name, shown in GET /api/health/info. |
| `QuotaOptions:DefaultPlan` | - | string | `free` | product | local, dev, test, prod | The plan whose limits apply to a tenant with no plan of its own. |
| `QuotaOptions:Enabled` | - | bool | `false` | product | local, dev, test, prod | Turns quota enforcement on or off. |
| `QuotaOptions:ExemptRootTenant` | - | bool | `true` | product | local, dev, test, prod | Leaves the platform's root tenant out of quota enforcement. |
| `QuotaOptions:KeyPrefix` | - | string | - | product | local, dev, test, prod | A prefix for the quota counters in Redis. |
| `QuotaOptions:Plans` | - | object | - | product | local, dev, test, prod | The plans and the limit of each quota in them. |
| `QuotaOptions:Redis` | - | string (secret) | - | product | local, dev, test, prod | The Redis connection for quota counters; secret. Unset keeps the counters in memory in each replica, fine only locally. |
| `RateLimitingOptions:Auth:PermitLimit` | - | int | `10` | product | local, dev, test, prod | How many requests the sign-in endpoints allow per window and client. |
| `RateLimitingOptions:Auth:QueueLimit` | - | int | `0` | product | local, dev, test, prod | How many sign-in requests wait when the limit is reached; 0 refuses at once. |
| `RateLimitingOptions:Auth:WindowSeconds` | - | int | `60` | product | local, dev, test, prod | The length of the sign-in rate-limit window, in seconds. |
| `RateLimitingOptions:Enabled` | - | bool | `true` | product | local, dev, test, prod | Rate limiting is on in a deployment and off locally. |
| `RateLimitingOptions:Ip:PermitLimit` | - | int | `300` | product | local, dev, test, prod | How many requests one IP address may make per window. |
| `RateLimitingOptions:Ip:QueueLimit` | - | int | `0` | product | local, dev, test, prod | How many requests from one IP address wait when the limit is reached; 0 refuses at once. |
| `RateLimitingOptions:Ip:WindowSeconds` | - | int | `60` | product | local, dev, test, prod | The length of the per-IP rate-limit window, in seconds. |
| `RateLimitingOptions:Tenant:PermitLimit` | - | int | `1000` | product | local, dev, test, prod | How many requests one tenant may make per window. |
| `RateLimitingOptions:Tenant:QueueLimit` | - | int | `0` | product | local, dev, test, prod | How many requests of one tenant wait when the limit is reached; 0 refuses at once. |
| `RateLimitingOptions:Tenant:WindowSeconds` | - | int | `60` | product | local, dev, test, prod | The length of the per-tenant rate-limit window, in seconds. |
| `RateLimitingOptions:User:PermitLimit` | - | int | `200` | product | local, dev, test, prod | How many requests one signed-in user may make per window. |
| `RateLimitingOptions:User:QueueLimit` | - | int | `0` | product | local, dev, test, prod | How many requests of one user wait when the limit is reached; 0 refuses at once. |
| `RateLimitingOptions:User:WindowSeconds` | - | int | `60` | product | local, dev, test, prod | The length of the per-user rate-limit window, in seconds. |
| `SecurityHeadersOptions:AllowInlineStyles` | - | bool | `true` | product | local, dev, test, prod | Lets the content security policy allow inline styles. |
| `SecurityHeadersOptions:Enabled` | - | bool | `true` | product | local, dev, test, prod | Adds the security headers to every response. |
| `SecurityHeadersOptions:ExcludedPaths` | - | string[] | - | product | local, dev, test, prod | Paths that get no security headers; appsettings.json lists the API documentation, /scalar and /openapi. |
| `SecurityHeadersOptions:ScriptSources` | - | string[] | - | product | local, dev, test, prod | Extra script origins the content security policy allows. |
| `SecurityHeadersOptions:StyleSources` | - | string[] | - | product | local, dev, test, prod | Extra style origins the content security policy allows. |
| `Seed:DefaultAdminPassword` | `SEED_ADMIN_PASSWORD` | string (secret) | - | stamp | local, dev, test, prod | The password of the first product admin account. |
| `Seed:Demo` | `SEED_DEMO` | bool | - | stamp | local, dev, test, prod | Seeds the demo tenants; the migrator reads it. Never where real data is. |
| `Seed:DemoPassword` | - | string (secret) | - | product | local | The public password of the demo accounts; a local value only. |
| `Serilog:MinimumLevel:Default` | - | string | `Information` | product | local, dev, test, prod | The minimum level of the log; the framework writes the console (JSON lines in a deployed environment, D-48). |
| `SsoOptions:MaxTokenAge` | - | duration | `00:10:00` | product | local, dev, test, prod | The oldest an ID token from a single sign-on provider may be and still be accepted. |
| `SsoOptions:Providers` | - | object | - | product | local, dev, test, prod | The single sign-on providers the API trusts, each with its authority and client id. |
| `Storage:Provider` | `S3_ENDPOINT` | string | `local` | platform | local, dev, test, prod | local (disk) or s3; the platform's S3_ENDPOINT switches it to s3. |
| `Storage:S3:AccessKey` | `S3_ACCESS_KEY` | string (secret) | - | platform | local, dev, test, prod | The access key of the S3 storage. |
| `Storage:S3:Bucket` | `S3_BUCKET` | string | - | platform | local, dev, test, prod | The bucket that holds the files. |
| `Storage:S3:ForcePathStyle` | - | bool | `false` | product | local, dev, test, prod | Addresses the bucket as a path, not as a host name; needed by MinIO and similar servers. |
| `Storage:S3:Prefix` | - | string | - | product | local, dev, test, prod | A folder prefix put before every object key in the bucket. |
| `Storage:S3:PresignServiceUrl` | `S3_PUBLIC_ENDPOINT` | string | - | platform | local, dev, test, prod | The address that signed links are built against, when it differs from the internal one. |
| `Storage:S3:PublicBaseUrl` | `S3_PUBLIC_ENDPOINT` | string | - | platform | local, dev, test, prod | The public address browsers use to read public files. |
| `Storage:S3:PublicRead` | - | bool | `true` | product | local, dev, test, prod | Treats stored files as publicly readable by address. |
| `Storage:S3:Region` | - | string | - | product | local, dev, test, prod | The region of the S3 storage. |
| `Storage:S3:SecretKey` | `S3_SECRET_KEY` | string (secret) | - | platform | local, dev, test, prod | The secret key of the S3 storage. |
| `Storage:S3:ServiceUrl` | `S3_ENDPOINT` | string | - | platform | local, dev, test, prod | The internal address of the S3 service the API calls. |
| `TenancyOptions:Mode` | - | string | `Multitenant` | product | local, dev, test, prod | Whether the host serves many tenants (Multitenant) or one (SingleTenant). |
| `TenancyOptions:SingleTenant:AdminEmail` | - | string | - | product | local, dev, test, prod | The e-mail of the first admin of the single tenant. |
| `TenancyOptions:SingleTenant:Country` | - | string | - | product | local, dev, test, prod | The country code of the single tenant. |
| `TenancyOptions:SingleTenant:Id` | - | string | - | product | local, dev, test, prod | The id of the single tenant. |
| `TenancyOptions:SingleTenant:Name` | - | string | - | product | local, dev, test, prod | The display name of the single tenant. |
| `TrustedProxyOptions:ForwardLimit` | - | int | `1` | product | local, dev, test, prod | How many proxies in front of the API may add to the forwarded headers. |
| `TrustedProxyOptions:KnownNetworks` | - | string[] | - | product | local, dev, test, prod | The networks, in CIDR notation, whose forwarded headers the API trusts. |
| `TrustedProxyOptions:KnownProxies` | - | string[] | - | product | local, dev, test, prod | The proxy addresses whose forwarded headers the API trusts. |
| `TurnstileOptions:HeaderName` | - | string | `X-Turnstile-Token` | product | local, dev, test, prod | The request header that carries the Turnstile token. |
| `TurnstileOptions:SecretKey` | `TURNSTILE_SECRET_KEY` | string (secret) | - | stamp | local, dev, test, prod | The Cloudflare Turnstile secret; secret, without it a protected endpoint refuses every request. |
| `TurnstileOptions:Timeout` | - | duration | `00:00:10` | product | local, dev, test, prod | How long the API waits for Cloudflare to verify a token. |
| `TurnstileOptions:VerifyUrl` | - | url | `https://challenges.cloudflare.com/turnstile/v0/siteverify` | product | local, dev, test, prod | The Cloudflare address that verifies Turnstile tokens. |
| `TwoFactorOptions:Issuer` | - | string | `Trislab` | product | local, dev, test, prod | The name an authenticator app shows for the account. |
<!-- config-manifest:end api -->
