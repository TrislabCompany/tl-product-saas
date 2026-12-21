---
name: add-module
description: Create a new module (bounded context) — runtime + Contracts projects, IModule, DbContext, permissions, migrations, and its module.json (the host's lists are generated from it). Use when adding a distinct business domain. For a feature in an existing module, use add-feature.
argument-hint: "[ModuleName]"
metadata:
  owner: template-saas
  ownership: shared
---

# Add Module

High-ceremony. The part people get wrong is **registration — a missing Mediator type leaves the handlers
silently undiscovered**. Registration is generated from the module's own `module.json` (see Step 6): adding a
module edits no file another module edits, so two modules built in parallel merge without a conflict.
Architecture rules: `.claude/rules/architecture.md`.

## Step 0 — Data model first

Before any code, draft `src/Modules/{Name}/data-model.md` in business terms (the sections are in `docs/modules.md`, "The data model file"): the entities, and for each field its shared name, kind of value, meaning and whether it is required, plus the demo data. Use the shared field names of tl-framework (`docs/field-names.md`) and reuse a name that exists. Ask the person only what is unclear, show the draft, and build after a yes. `Architecture.Tests` fails a module without the file or without its `## Entities` and `## Demo data` sections. Never add an allow-list: a product has none.

## The fast way: one command

```bash
node scripts/add-module.mjs {Name}      # a product's own module, in src/Modules/{Name}, order 1000
```

It writes the two projects, a starting `data-model.md` (replace it with the agreed model) and a test project (an entity, its own schema `{name}`, a create and a get endpoint with validator, permissions, the localization catalog), adds them to `src/App.slnx`, registers the module in `App.Api` and `App.DbMigrator` (the four places of Step 6, at the `[product-modules]` anchors) and creates the first migration, `Baseline`. Then edit the entity and the endpoints to your domain, and run `node scripts/affected-tests.mjs`. `ci / ci` runs `node scripts/add-module.mjs Sample --verify` on every change to `src/`: it adds a throw-away module, builds it, runs its tests and `Architecture.Tests`, and puts every file back, so this skill cannot rot.

The steps below say what the script does and what it leaves to you. Keep what it generates: `Schema` is a `public const string` of the DbContext, which the module boundary tests read to know the schema the module owns (`ModuleBoundaryTests`, `docs/modules.md`). A module uses another only through `Modules.{Other}.Contracts`; no module queries another's schema. Lines tagged `[product-modules]` in the hosts, the project files and the solution are the script's anchors: never remove them.

## Is it really a new module?

A new module has its own domain entities and is a distinct bounded context. An operation in an existing domain is a feature: use `add-feature` or `add-full-slice` instead.

## Projects

```text
src/Modules/{Name}/
├── Modules.{Name}/            ← runtime (internal): Domain/, Data/, Features/v1/, {Name}Module.cs
└── Modules.{Name}.Contracts/  ← public API: v1/ (commands/queries), Dtos/, Authorization/, Events/
```

**Copy an existing module's two `.csproj` files** (e.g. `Modules.Catalog`) and rename — don't hand-write
project references. The runtime project references its Contracts project + the BuildingBlocks it needs;
the Contracts project references `Mediator` + shared contracts.

## Step 1 — `[TrislabModule]` is an ASSEMBLY attribute (not class-level)

In `{Name}Module.cs`, above the namespace:

```csharp
[assembly: TrislabModule(typeof(Trislab.Modules.{Name}.{Name}Module), 900)]   // (Type, order)

namespace Trislab.Modules.{Name};

public sealed class {Name}Module : IModule
{
    // Required: TenancyModes.All, or Multitenant when the module needs the tenant catalog.
    public TenancyModes SupportedTenancyModes => TenancyModes.All;

    public void ConfigureServices(IHostApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        PermissionConstants.Register({Name}Permissions.All);
        builder.Services.AddTrislabDbContext<{Name}DbContext>();
        builder.Services.AddScoped<IDbInitializer, {Name}DbInitializer>();

        // Only if the module HANDLES integration events:
        // builder.Services.AddIntegrationEventHandlers(typeof({Name}Module).Assembly);
        //
        // Publishing needs no registration at all — the outbox is framework-owned
        // (host calls AddEventingCore once). Inject IOutboxWriter and publish.
        // Never register a per-module outbox store; see .claude/rules/eventing.md.

        builder.Services.AddHealthChecks()
            .AddDbContextCheck<{Name}DbContext>(name: "db:{name}");
    }

    public void ConfigureMiddleware(IApplicationBuilder app) { }   // optional, runs after auth

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        var versionSet = endpoints.NewApiVersionSet().HasApiVersion(new ApiVersion(1)).ReportApiVersions().Build();
        var group = endpoints.MapGroup("api/v{version:apiVersion}/{name}")
            .WithTags("{Name}").WithApiVersionSet(versionSet).RequireAuthorization();
        // group.MapCreate{Entity}Endpoint();  …
    }
}
```

`Order` controls load sequence (Auditing 300, Files 350, Webhooks 400, SubscriptionsUsage 500, Catalog 600, Tickets 700, Notifications 750, Chat 800). If your module consumes another's events, load after it.

## Step 2 — Permissions (Contracts/Authorization)

`{Name}Permissions` with nested resource classes and an `All` collection registered via `PermissionConstants.Register({Name}Permissions.All)`. Mirror the shape of `CatalogPermissions`.

## Step 3 — DbContext (extends `BaseDbContext`)

```csharp
public sealed class {Name}DbContext : BaseDbContext
{
    public const string Schema = "{name}";

    public {Name}DbContext(
        ITenantAccessor tenants,
        DbContextOptions<{Name}DbContext> options,
        IOptions<DatabaseOptions> settings,
        IHostEnvironment environment)
        : base(tenants, options, settings, environment) { }

    public DbSet<{Entity}> {Entities} => Set<{Entity}>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.HasDefaultSchema(Schema);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof({Name}DbContext).Assembly);
        base.OnModelCreating(modelBuilder);   // MUST be last — applies tenant + soft-delete filters
    }
}
```

## Step 3b — Localization catalog (module-owned messages)

Every client-visible message the module throws or validates lives in its own JSON catalog, so the
module ships localized from its first feature. Mirror `Modules.Tickets/Localization/`:

```csharp
// src/Modules/{Name}/Modules.{Name}/Localization/{Name}Resources.cs
namespace Trislab.Modules.{Name}.Localization;

/// <summary>Marker type binding <c>IStringLocalizer&lt;{Name}Resources&gt;</c> to the {Name} JSON catalog.</summary>
public sealed class {Name}Resources;
```

- `Localization/en-US/{Name}Resources.json` and `Localization/sl-SI/{Name}Resources.json`: a flat JSON
  object of key and text in each language, every key in both. Start both as `{}`.
- `src/Directory.Build.props` embeds every `Localization/{culture}/*.json` as `i18n/{culture}/{file}`, and
  the localizer finds a catalog by its marker's short name, so keep the file name equal to the marker's
  class name; no `<EmbeddedResource>` item is needed.
- A catalog file holds at most 300 keys (`CatalogParityTests`); split a bigger one by feature into a
  catalog with its own marker.
- Add `S2094` to the runtime csproj's `<NoWarn>` (the marker is an empty class on purpose).
- No per-module registration: `AddTrislabLocalization` in the host serves every catalog.

Throws use `.Localized<{Name}Resources>("{Name}.Case", args)` and validators inject
`IStringLocalizer<{Name}Resources>` (see **add-feature**). Once the module is referenced from
`App.Api` (Step 4), `Architecture.Tests` picks the catalog up on its own: `CatalogParityTests`
checks the sl-SI file against the en-US one and `LocalizedKeyReferenceTests` fails on any key the
code uses that the catalog lacks, which also catches a wrong file name. Rules: `.claude/rules/localization.md`.

## Step 4 — Solution + project references

```bash
dotnet sln src/App.slnx add src/Modules/{Name}/Modules.{Name}/Modules.{Name}.csproj
dotnet sln src/App.slnx add src/Modules/{Name}/Modules.{Name}.Contracts/Modules.{Name}.Contracts.csproj
```

Add a `<ProjectReference>` to the runtime module from **both** `App.Api` and `App.DbMigrator`.

## Step 5 — Migrations

The module ships its own migrations. Register its context with its schema, `AddTrislabDbContext<{Name}DbContext>({Name}DbContext.Schema)`, so its history table lives there; then create its first migration, named `Baseline`, into `Migrations/` of the runtime project (see **create-migration**, `--project src/Modules/{Name}/Modules.{Name} --output-dir Migrations`).

## Step 6 — ⚠️ Describe the module; the host's lists are generated

Write `src/Modules/{Name}/module.json` (the script does it):

```json
{
  "moduleType": "Trislab.Modules.{Name}.{Name}Module",
  "mediator": ["Trislab.Modules.{Name}.Contracts.{Name}ContractsMarker", "Trislab.Modules.{Name}.{Name}Module"]
}
```

Then run `python3 scripts/generate-modules.py`. It writes the Mediator registration, the module assemblies and the
services of the module (`src/Host/App.Api/Modules.g.cs`, compiled into **both** the API and the migrator), the
package and project references (`src/Host/Modules.g.props`) and the solution folders (`src/App.slnx`). **Never edit
those files, `Program.cs` of a host or `App.Api.csproj` to list a module.**

Miss the Mediator type in `mediator` → handlers silently undiscovered. Two modules built in parallel each add only their
own folder, so they merge without a conflict (`.gitattributes` gives the generated files `merge=union`); after a
merge of both, run the generator once more. Each module has its own `DbContext` and `Migrations` folder, so there is no
shared EF snapshot.

A module with pages in the dashboard also adds `clients/dashboard/src/modules/{module}/module.ts` (its menu
section or item, its routes with the gate of the menu item, the menu texts in both languages and the catalogs of its
pages: copy `catalog/module.ts`), then runs the generator again. `nav-data.ts`, `routes.tsx` and `i18n.ts` are not
edited.

## Step 7 — Verify

```bash
dotnet build src/App.slnx                  # 0 warnings
dotnet test src/Tests/Architecture.Tests           # boundary + tenant-isolation rules must pass
dotnet test src/App.slnx
dotnet run --project src/Host/App.DbMigrator -- list-pending   # the new context shows up
```

Then call one endpoint and confirm its handler runs: a missing Mediator marker compiles but leaves the handler undiscovered. Finish with the `architecture-guard` subagent.

## Checklist

- [ ] `data-model.md` agreed with the person before the code (Step 0)
- [ ] Two projects (copied csproj) and a test project; `module.json` written; `python3 scripts/generate-modules.py` run (it adds them to `.slnx` and references them from Api + DbMigrator)
- [ ] `[assembly: TrislabModule(typeof({Name}Module), order)]` (assembly-level, positional)
- [ ] `IModule`: `SupportedTenancyModes`, `AddTrislabDbContext<T>()`, `PermissionConstants.Register`, version-set group, eventing trio if needed
- [ ] `{Name}DbContext : BaseDbContext`, 4-arg ctor, `base.OnModelCreating` last
- [ ] `{Name}Permissions` in Contracts/Authorization
- [ ] `Localization/{Name}Resources.cs` marker + `en-US/{Name}Resources.json` and `sl-SI/{Name}Resources.json`, `S2094` in `<NoWarn>`
- [ ] Migrations folder + initial migration (`--context {Name}DbContext`)
- [ ] **Registered through `module.json`** (Contracts marker + module type in `mediator`); `python3 scripts/generate-modules.py --check` passes; no host file edited by hand
- [ ] `public const string Schema` on the DbContext, no other module uses its schema or its runtime project
- [ ] Build + Architecture.Tests green (module boundary tests included)
