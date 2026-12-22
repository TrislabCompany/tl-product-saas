---
paths:
  - "src/**/*.cs"
  - "src/**/*.csproj"
  - "src/Directory.*.props"
---

# Architecture rules

Modular Monolith + Vertical Slice Architecture (VSA). Read this before adding/moving modules or touching wiring.

## Layers & dependency direction

```text
src/Host (composition root)  →  Modules.{Name} (runtime)  →  Modules.{Name}.Contracts (public API)
                             →  Trislab.Framework.* and Trislab.Modules.* (packages)
```

- **Framework building blocks and modules** are packages, at one version (`TrislabFrameworkVersion`). Their source is in `tl-framework`; never copy or change it here (`AGENTS.md`).
- **A product's modules** (`src/Modules/{Name}/`) — bounded contexts. Each = a runtime project (internal, with its own `Migrations/`) + a `.Contracts` project (public API: commands, queries, events, DTOs, service interfaces).
- **Samples** (`src/Samples/{Name}/`) — Catalog, Tickets and Chat, built like modules, with their tests beside them.
- A module **MUST NOT** reference another module's runtime project — only its `.Contracts`. Enforced by `Architecture.Tests` (NetArchTest).

## Module = runtime + Contracts

```text
Modules.Identity/            ← runtime (internal): handlers, services, domain, data
Modules.Identity.Contracts/  ← public: ICommand/IQuery types, DTOs, events, service interfaces
```

Cross-module communication: through Contracts service interfaces or integration events only.

## Reuse first, share at three

Before you write a new entity, module, endpoint group or page, look in the framework: `tl-framework` `docs/modules.md`, the `Trislab.Modules.*` packages, `@trislabcompany/framework-ui`. Reuse what is there; never copy framework code here (golden rule 1).

- **One product needs it:** build it here, in this product's own module or feature.
- **A second product needs the same:** keep building it here, and mark it as a candidate with a comment that names the other product; say so in the PR.
- **A third product needs it:** stop. Report to the user what can be shared, what stays in each product as a profile, and what moving it to `tl-framework` affects: the products and their migrations, the `.Contracts` and package API, breaking changes and the version, demo data and translations. Nothing moves without a yes; the move is agreed with the team that owns the framework.

## The client side of a module

A framework module's pages become a package `@trislabcompany/module-<name>` (the first, `module-identity`, is the dashboard's identity pages since step 38b; Chat and Tickets follow in step 39). Until then their pages live in `clients/`, and the same rules hold for them and for a product's own features:

- A module or feature exposes only its index: pages, sections, an API client typed like its `.Contracts`, its translation namespace, its routes and sections as values. Nothing imports its internals.
- It calls `/api` relative to its own origin and never reads, stores or sends a token itself (the BFF takes the token out of the browser in step 38b; until then only `src/auth/` touches it).
- It hides what the user's permissions don't allow (`frontend/shared.md`); the server still checks.
- The app composes features in its routes; a feature never imports another feature.

## Shared cores: a party with profiles

People and organizations several modules need live in one party module (in `tl-framework`; not built yet). A module keeps only a `PartyId` and reads the party through `Parties.Contracts`; what it adds (an employee, a member, a client) is a 1:1 profile table keyed by `PartyId` in its own module, never extra columns in the party and never inheritance. An issued document keeps its own copy of the party. Until the party module exists, a product's own person table is a candidate under the rule of three above.

## Feature folder layout (VSA)

Each feature is a vertical slice in `Features/v{version}/{Area}/{Feature}/`:

```text
Features/v1/Users/RegisterUser/
├── RegisterUserEndpoint.cs          # minimal API endpoint
├── RegisterUserCommandHandler.cs    # CQRS handler (public sealed)
└── RegisterUserCommandValidator.cs  # FluentValidation
```

Module support folders: `Domain/`, `Data/`, `Services/`, `Events/`, `Authorization/`.

## IModule registration

Each module implements `IModule`, declared via an **assembly-level** `[TrislabModule]` attribute (positional `(Type moduleType, int order = 0)`) — **not** a class-level `[TrislabModule(Order = n)]`:

```csharp
[assembly: TrislabModule(typeof(Trislab.Modules.Identity.IdentityModule), 1)]   // above the namespace

namespace Trislab.Modules.Identity;

public sealed class IdentityModule : IModule
{
    public TenancyModes SupportedTenancyModes => TenancyModes.All;   // required: Multitenant, SingleTenant or All

    public void ConfigureServices(IHostApplicationBuilder builder) { ... }
    public void ConfigureMiddleware(IApplicationBuilder app) { ... }   // optional, runs AFTER UseAuthentication
    public void MapEndpoints(IEndpointRouteBuilder endpoints) { ... }
}
```

**Tenancy modes.** Every module declares `SupportedTenancyModes` (`TenancyModes.All`, or `Multitenant` when it needs the tenant catalog, as Multitenancy and SubscriptionsUsage do). `ModuleLoader.AddModules` throws at start-up, naming the module and `TenancyOptions:Mode`, when a module is registered in a mode it doesn't support. A host that serves both modes passes its assembly list through `ModuleLoader.SelectSupported(mode, assemblies)`. A module that supports single-tenant mode must not reference `Modules.Multitenancy` or its `.Contracts` (`Architecture.Tests` checks it), and must not assume a tenant catalog: read the tenant through `ITenantAccessor`, which both modes fill. Data is stamped with the tenant in both modes.

`ModuleLoader.AddModules` (tl-framework `src/BuildingBlocks/Web/Modules/ModuleLoader.cs`) discovers `[TrislabModule]` attributes, orders by `Order` then name, instantiates each, and calls `ConfigureServices`. Endpoints map under `api/v{version:apiVersion}/{module}`.

## ⚠️ Module registration is generated: describe the module, never edit a host list

The lists that name every module (Mediator, the module assemblies, the project references, the solution folders, the dashboard's menu) are **generated** by `python3 scripts/generate-modules.py` from a description each module owns, so adding a module edits no file another module edits. Never edit `Modules.g.cs`, `Modules.g.props`, the `[modules:begin]` region of `src/App.slnx` or `modules.g.ts` by hand: run the generator.

| What you write | Where | If it is wrong |
| --- | --- | --- |
| `moduleType` and `mediator` (a Contracts type **and** the module type) | `src/Modules/<Name>/module.json` (a package module: `src/Host/PackageModules/<Name>.json`) | A missing Mediator type: handlers silently undiscovered. A wrong `moduleType`: the host does not compile |
| the module's projects | `src/Modules/<Name>/Modules.<Name>`, `.Contracts`, `<Name>.Tests` | Not referenced by the hosts or the solution |

The generated `src/Host/App.Api/Modules.g.cs` is compiled into the API and linked into the migrator, so the two hosts always have the same modules. `python3 scripts/generate-modules.py --check` (in `ci / ci`) fails on a stale file. After wiring, the fastest sanity check is: build, hit the endpoint, confirm the handler runs.

## DI & handler conventions

- Mediator handlers: `public sealed`, implement `ICommandHandler<T,TResponse>` / `IQueryHandler<T,TResponse>`, return `ValueTask<T>` (golden rule 5). `ServiceLifetime.Scoped`.
- Validators auto-register via `ModuleLoader` (`AddValidatorsFromAssemblies`). Name them `{Command}Validator`.
- Prefer constructor injection / primary constructors. Watch DI lifetimes: stateful singletons must be thread-safe (use `ConcurrentDictionary` / immutable snapshots).

## Middleware ordering (critical)

In tl-framework `src/BuildingBlocks/Web/Extensions.cs` (`UseTrislabPlatform`):

1. ExceptionHandler → ResponseCompression
2. **CORS before HTTPS redirect** (so OPTIONS preflight isn't 307-redirected)
3. HttpsRedirection → SecurityHeaders → static files → Routing
4. **`UseAuthentication`**
5. **`UseTrislabLocalization`** — request localization, sits **between `UseAuthentication` and `UseAuthorization`** so the user-`locale`-claim culture provider can read `HttpContext.User`
6. **`UseModuleMiddlewares`** — each module's `ConfigureMiddleware`, runs **after** auth
7. RateLimiting → Quotas → `UseAuthorization` → `MapModules`

`app.UseTrislabTenancy()` (Finbuckle `UseMultiTenant()`, from the `Tenancy` building block) runs in `Program.cs` **before** `UseTrislabPlatform`, i.e. **before `UseAuthentication`**. In multi-tenant mode Finbuckle's `ClaimStrategy` authenticates on its own, so authenticated requests resolve by tenant claim and anonymous ones by the `tenant` header; in single-tenant mode the static strategy always resolves the fixed tenant and the quota middleware is not added. `builder.AddTrislabTenancy()` is called first in `Program.cs`, before `AddTrislabPlatform` and `AddModules`. See `modules/multitenancy.md`.

## Static/global state

No global mutable static collections enumerated under concurrency. `Audit` (Auditing module) swaps an immutable `IAuditEnricher[]` atomically; `ModuleLoader` guards with a lock. Follow that pattern if you must hold process-global state.

## Configuration & options

How to add a setting or a secret, step by step: `configuration.md`.

- `appsettings.json` (+ `.Development`) live in `src/Host/App.Api/`; a deployed environment has no file of its own. DbMigrator links the same files.
- Bind config with the Options pattern: `AddOptions<T>().BindConfiguration(nameof(T))`, section name == type name (e.g. `JwtOptions`, `DatabaseOptions`, `CachingOptions`, `CorsOptions`, `QuotaOptions`, `RateLimitingOptions`; **storage section is `Storage`**, not `StorageOptions`). Add `.ValidateDataAnnotations().ValidateOnStart()` for fail-fast.
- Validate critical options via `IValidatableObject` — `JwtOptions` requires `SigningKey` ≥32 chars and **rejects placeholder strings containing `"replace-with"`**; `DatabaseOptions` rejects empty connection strings.
- **Tenancy mode** is an option, not a platform setting: `TenancyOptions:Mode` (`Multitenant` default, `SingleTenant`) and `TenancyOptions:SingleTenant:{Id,Name,Country,AdminEmail}`, read by `AddTrislabTenancy()` (`docs/configuration.md`). Code that must read the mode before the host is built uses `TenancyOptions.ReadMode(configuration)`; at run time it reads `IOptions<TenancyOptions>`.
- **Platform settings** (`Program.cs`, first line after the builder): `AddPlatformSettings()` from `Platform/PlatformConfiguration.cs` maps `DATABASE_URL`, `REDIS_URL`, `MESSAGING_URL`, `S3_*` and the secrets onto the options. It is the only code that reads those names; the migrator compiles the same file. See `docs/configuration.md`.
- **Validation at start, in every environment**: the packages validate every options class, so a missing `DatabaseOptions:ConnectionString` (`DATABASE_URL`), `JwtOptions:SigningKey` (`JWT_SIGNING_KEY`) or `FrontendOptions:DefaultOrigin` stops the host and names the key; `Program.cs` has no checks of its own. Every other service falls back to what needs no service. Local values for the AppHost are in `appsettings.Development.json` and `AppHost.cs`; the storage keys are Aspire secret parameters.
- Platform composition is one call each: `builder.AddTrislabPlatform(o => { o.Enable... })` (DI) and `app.UseTrislabPlatform(...)` (middleware). Feature flags toggle Caching/Jobs/Mailing/Quotas/Sse/Realtime/OpenTelemetry/CORS/Idempotency.
