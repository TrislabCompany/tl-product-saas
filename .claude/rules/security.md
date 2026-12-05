---
paths:
  - "src/BuildingBlocks/Web/**"
  - "src/BuildingBlocks/Quota/**"
  - "src/Host/App.Api/**"
  - "src/Samples/**"
  - "src/Modules/**"
  - "clients/**/src/auth/**"
---

# Web security & request governance

CORS, security headers, rate limiting, idempotency, quota enforcement. `src/BuildingBlocks/Web/` + `Quota/`.
The sections after the first describe the framework's building blocks, which this product uses as packages (`AGENTS.md`, rules index). Sign-in, tokens and permissions are the framework's Identity module: its rules are in `tl-framework` (`.claude/rules/modules/identity.md`); for the global exception handler see `api-conventions.md`.

## The security model in this starter (D-46)

What this product keeps. Parts marked "step 38b" are decided and not built yet.

- **Two apps, two kinds of user.** The dashboard (`clients/dashboard`) is for a tenant's users and its admins, who manage the tenant's users (by invitation), roles, groups, sessions and audit. The admin console (`clients/admin`) is for **product admins**, the members of the root tenant (called "operators" before D-46): they manage tenants and the root tenant's own users, and only read inside a customer tenant (D-44; `frontend/admin.md`). From step 38b they may also lock or unlock an account and invite a user in a tenant's name, through root endpoints, audited.
- **Permissions are code.** A module declares them in its `.Contracts/Authorization/<Name>Permissions.cs` and registers them; every endpoint here has `.RequirePermission(...)` or `.AllowAnonymous()` with the reason, and a test (`src/Tests/Architecture.Tests/AuthorizationMetadataTests.cs` keeps the gates from failing open). A tenant combines permissions into its own roles and groups; it never defines a permission.
- **The server decides.** The front ends read the user's permissions from `GET /api/v1/identity/permissions` and hide what the user can't do (`frontend/*.md`); the API checks every call against the database, never against token claims.
- **The token stays small** (step 38b): only the user id, tenant, session, security stamp and, while impersonating, the actor. Today it also carries the e-mail, name, phone and roles; don't read them from the token in new code: use `/identity/me` (step 38b) or the profile endpoint.
- **No token in the browser:** each app's web app (`src/Host/App.Web`) is its backend-for-frontend (BFF): it keeps the tokens, refreshes and revokes them, names the app to the API (`X-Trislab-App` from its `Bff:App`; the browser's is dropped), and forwards `/api`; the browser holds only the httpOnly cookie `__Host-bff`, and every unsafe call carries `X-CSRF`. Both apps run on it. No page code reads, stores or sends a token; the SSE stream's single-use token is the one value the page passes on.
- **Impersonation goes through the BFF, never the page.** An approved request starts in the admin console (`POST /impersonation/start`): its BFF recognises the start and keeps the read-only token in its session, and `/bff/session` answers `impersonating`. The console then asks its BFF for a one-time code (`handOffImpersonation("dashboard")`, framework-ui) and posts it in a form to the dashboard's `/bff/impersonation/redeem`, which redeems it with the API and starts the dashboard's own session; the code is 256 random bits, lasts 60 seconds, belongs to one app and is redeemed once. The settings are `Bff:Impersonation`: the admin console's `Targets:dashboard:RedeemUrl` and `App`, and the dashboard's `AllowedOrigins`, the admin console's origin (empty closes the redeem route with a 404, and a post from another origin is refused). A stamp derives both from `PLATFORM_PUBLIC_URLS` (`WebPlatformSettings.cs`); Compose and the AppHost set them for the local ports. Ending it (`POST /impersonation/end`, answered by the BFF with `{restored}`) restores the impersonator's own session in that app, or ends the session when it has none. Tests: `ImpersonationHandoffTests`, `access-requests.spec.ts`.
- **Sign-in** is e-mail and password, with the authenticator code when the account has one, or single sign-on through the BFF (Trislab's Entra ID in the starter, configuration only: `docs/configuration.md` section 4b). Both apps have both.
- **Machines use service accounts** (step 38b): the dashboard's API keys page (a placeholder today) creates a key a tenant admin gives roles to; the key is shown once, stored hashed, expires and can be revoked.
- **OpenAPI and Scalar** are on in Development and off in Production (`appsettings.json` is off, `appsettings.Development.json` turns it on); from step 38b they also need a permission wherever they are on.

## CORS (`Web/Cors/`) — the SignalR gotcha

Policy `TrislabCorsPolicy`. When `CorsOptions.AllowAll=true` it uses **`SetIsOriginAllowed(_ => true).AllowAnyHeader().AllowAnyMethod().AllowCredentials()`** — deliberately **NOT `AllowAnyOrigin()`**. `Access-Control-Allow-Origin: *` is illegal with credentialed requests, and **SignalR's negotiate always runs credentialed**, so `AllowAnyOrigin()` silently breaks SignalR while REST keeps working. Never "simplify" it to `AllowAnyOrigin()`. `UseTrislabCors()` runs **before** `UseHttpsRedirection()` so OPTIONS preflight isn't 307-redirected.

## Front-end origin for outbound links (`Web/Frontend/`)

`IFrontendOriginResolver` builds the origin of user-facing links sent in e-mails (password reset, e-mail confirmation). Backed by **`FrontendOptions`**, deliberately separate from `CorsOptions`: CORS governs which browsers may *call* the API, this governs which origins may appear *inside an outbound link*. Never merge the two lists — coupling them breaks same-origin/reverse-proxy topologies and overloads a security boundary.

- **`ResolveForCurrentRequest()`** — self-service flows only (forgot-password, self-register), where the caller *is* the recipient. Validates the request `Origin` against `FrontendOptions:AllowedOrigins` and returns the **canonical configured entry**, never the client's string. Present-but-unlisted against a non-empty list → `CustomException(HttpStatusCode.BadRequest)`: these endpoints are anonymous, so a forged header must never reach an e-mail. No `Origin` header, or an empty/all-unparseable list, falls through to the default.
- **`ResolveDefault()`** — product-admin-driven flows (admin register, resend-confirmation) and background jobs, where the caller is **not** the recipient. Chain: `FrontendOptions:DefaultOrigin` → throw. Never the caller's `Origin`, or a product admin would send a tenant user a link into the admin console; and never the request's `Host` either, which is the same string under a different name. There is deliberately no fallback to `OriginOptions:OriginUrl`: these links address SPA routes (`/confirm-email`, `/reset-password`), so the API's own origin would 404 them.

Picking the wrong method is a silent bug — both compile and both return a plausible origin. Match the method to **who receives the link**, not to who sent the request.

No `ValidateOnStart` on `FrontendOptions`, on purpose: a deployment that never sends such a link must not be taken down by the setting. `UseTrislabPlatform` logs at startup instead — `Warning` for an empty or all-typo allow-list (counted after normalization, so a list of nothing but typos reports as the empty list it effectively is), `Error` for a missing `DefaultOrigin`, since without it those flows return 500 rather than degrading. `OriginOptions:OriginUrl` keeps its own job — the API's own public base for back-end-served assets (avatars), read through `IRequestContext.Origin`.

## Security headers (`Web/Security/`)

`UseTrislabSecurityHeaders()` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, HSTS (HTTPS), and a CSP. `SecurityHeadersOptions.ExcludedPaths` defaults to `["/scalar","/openapi"]` (they manage their own scripts) — keep those excluded.

## Rate limiting (`Web/RateLimiting/`)

Chained partitioned fixed-window limiter: **tenant → user → IP** (defaults 1000 / 200 / 300 per 60s) + a stricter named `"auth"` policy (10/60s). Health paths are unlimited. Rejection → 429 + ProblemDetails + `Retry-After`. `RateLimitingOptions.Enabled` is read **eagerly** — when false the middleware is skipped entirely (tests set it via env var before host build).

## Idempotency (`Web/Idempotency/`)

Opt-in per endpoint with **`.WithIdempotency()`** on **authenticated** POST/PUTs that must be replay-safe (e.g. CreateTenant). Reads `Idempotency-Key` (max 128 chars, `DefaultTtl` 24h); a replay returns the cached status + body + `Location`/`ETag` and `Idempotency-Replayed: true`.

- **Key scope:** resolved tenant (never the raw `tenant` header) + operation (method + route pattern) + route values + caller (`GetUserId()`, else `"anon"`), via `CacheKeys.IdempotencyEntry`.
- **Only 2xx is stored**, before the body is sent, on `CancellationToken.None`. Probe and write must share one `IDistributedCache` + key + serializer, or replay silently never engages.
- **Concurrent duplicates:** in-flight reservation under a `lock:` prefix (Redis `SET NX`, else in-process, `ReservationTtl` default 1m); cache re-probed after the lock; duplicate in flight → **409** + `Retry-After: 1`. Probe, reserve and release all fail open.
- **`RequestAborted` is detached** while the handler runs, so a client disconnect can't cancel a committed side effect. Keep these handlers short; **never** on streaming or large-file endpoints (the response is buffered).
- **Never on `AllowAnonymous()`** endpoints — all anonymous callers share `"anon"`. `IdempotencyWiringTests` fails the build if one appears.

## Bot protection (`Web/BotProtection/`)

- A public form (an anonymous endpoint that creates something: a contact form, a sign-up, a lead) ends with `.RequireTurnstile()`. The filter refuses a request without a valid token in `X-Turnstile-Token` before the handler runs: 400 without a token, 403 when Cloudflare refuses it, 503 when the check can't be made.
- It **fails closed**: with no `TurnstileOptions:SecretKey` every request is refused. Never add a switch that lets requests through; locally and in tests use Cloudflare's test secrets (`TurnstileOptions.TestSecretThatPasses` / `TestSecretThatFails`).
- The front end renders `Turnstile` from `@trislabcompany/framework-ui` with the `PUBLIC_TURNSTILE_SITE_KEY` setting. Details: `docs/bot-protection.md`.

## Quota enforcement (`Quota/`)

`QuotaEnforcementMiddleware` charges 1 `ApiCalls` unit per request via `CheckAndRecordAsync`; over-limit → 429 + ProblemDetails + `Retry-After`, and sets `HttpContext.Items[QuotaRejected]` so auditing can tag it. Resources: `ApiCalls` (counter), `StorageBytes`, `Users`, `ActiveFeatureFlags` (gauges). Skips health/metrics, unresolved tenants, and the root tenant. **Pipeline:** runs after auth (needs tenant) and after the rate limiter. Inject `TimeProvider` (not `DateTimeOffset.UtcNow`) for any time math here — the subsystem is `TimeProvider`-based.

`IQuotaService`: `CheckAsync` (no mutation), `RecordAsync` (increment), `CheckAndRecordAsync` (atomic — won't increment past the limit). Store: Redis (`RedisQuotaService`) or per-process `InMemoryQuotaService` (dev/test). `NoopQuotaService` when disabled.
