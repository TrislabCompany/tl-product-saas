#!/usr/bin/env node
// Adds a product module to the host: `node scripts/add-module.mjs <Name>`.
//
// Creates src/Modules/<Name>/ (runtime, Contracts, tests) with its own schema, one entity with a create and a get
// endpoint, permissions, the localization catalog and the first migration `Baseline`, and a tenant isolation test in
// src/Tests/Integration.Tests/Tests/<Name>/. Adds the projects to src/App.slnx and registers the module in the host and
// the migrator at the `[product-modules]` anchors. Module order 1000 and up is a product's own (the framework's modules
// and the samples stay below).
//
//   node scripts/add-module.mjs Invoices            add the module, build, create the migration
//   node scripts/add-module.mjs Invoices --no-migration
//   node scripts/add-module.mjs Invoices --order 1010
//   node scripts/add-module.mjs Sample --verify     CI: add a throw-away module, build it, run its tests, the module
//                                                   boundary tests and its tenant isolation tests (Docker), then take
//                                                   out exactly what was added (see docs/modules.md).
//                                                   --skip-integration leaves the Docker tests out.
//
// Everything is checked before the first file is written, and a failed or interrupted run takes back what it added.
// Needs the .NET SDK and PACKAGES_TOKEN (the Trislab packages). Prints a summary and the errors, never a dump.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The hosts' files that get a line, with the anchor each is inserted at. */
export const ANCHORS = [
  ['src/Host/App.Api/Program.cs', '[product-modules:mediator]'],
  ['src/Host/App.Api/Program.cs', '[product-modules:assemblies]'],
  ['src/Host/App.Api/App.Api.csproj', '[product-modules]'],
  ['src/Host/App.DbMigrator/Program.cs', '[product-modules:mediator]'],
  ['src/Host/App.DbMigrator/Program.cs', '[product-modules:assemblies]'],
  ['src/Host/App.DbMigrator/App.DbMigrator.csproj', '[product-modules]'],
  ['src/App.slnx', '[product-modules]'],
];
/** Modules of the framework and the samples, always off limits, besides the ones found in the hosts. */
export const FRAMEWORK_MODULES = ['Identity', 'Multitenancy', 'Auditing', 'Files', 'Notifications', 'Webhooks', 'Translations', 'Parties',
  'SubscriptionsUsage', 'Billing', 'InvoiceDocuments', 'Catalog', 'Tickets', 'Chat', 'Eventing', 'Mailing', 'Jobs', 'Caching',
  'Quota'];
/** Schemas that other parts own. */
export const RESERVED_SCHEMAS = ['public', 'information_schema', 'pg_catalog', 'hangfire', 'eventing'];

export class UserError extends Error {}

/** `--order` and `--...` flags; the module name is the one argument that is not a flag or the value of --order. */
export function parseArgs(argv) {
  const flags = new Set();
  let name;
  let order = 1000;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--order') {
      const v = argv[++i];
      if (v === undefined || !/^\d+$/.test(v)) throw new UserError('--order needs a whole number from 1000 up');
      order = Number(v);
    } else if (a.startsWith('--')) {
      flags.add(a.slice(2));
    } else if (name === undefined) {
      name = a;
    } else {
      throw new UserError(`unexpected argument "${a}"`);
    }
  }
  return { name, order, flags };
}

/** Throws a UserError when the name, the order or the schema cannot be used. `taken` comes from `scanProduct`. */
export function validate({ name, order }, taken) {
  if (!/^[A-Z][A-Za-z0-9]{2,}$/.test(name)) throw new UserError(`"${name}" is not a PascalCase module name (3 letters or more, no dots)`);
  if (!Number.isInteger(order) || order < 1000) throw new UserError("--order must be a whole number from 1000 up (a product's own modules)");
  const lower = name.toLowerCase();
  const reserved = new Set([...FRAMEWORK_MODULES, ...taken.modules].map((m) => m.toLowerCase()));
  if (reserved.has(lower)) throw new UserError(`"${name}" is the name of a framework module or a sample; choose another`);
  if (RESERVED_SCHEMAS.includes(lower) || taken.schemas.map((s) => s.toLowerCase()).includes(lower)) {
    throw new UserError(`the schema "${lower}" is already owned by another module or the platform; choose another name`);
  }
  if (taken.orders.includes(order)) throw new UserError(`module order ${order} is already used; pass --order with a free number from 1000 up`);
}

/** Returns the text with `block` inserted before the line holding `anchor`, or throws when the anchor is missing. */
export function insertAtAnchor(text, anchor, lines, label) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lineRe = new RegExp(`^([ \\t]*)[^\\r\\n]*${anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\r\\n]*$`, 'm');
  const m = lineRe.exec(text);
  if (!m) throw new UserError(`${label} has no "${anchor}" anchor; restore it from the template (docs/modules.md)`);
  const block = lines.map((l) => `${m[1]}${l}${eol}`).join('');
  return { text: text.slice(0, m.index) + block + text.slice(m.index), block };
}

/** Takes out one inserted block, and nothing else. Returns the text, or null when the block is no longer in it. */
export function removeBlock(text, block) {
  const i = text.lastIndexOf(block);
  return i < 0 ? null : text.slice(0, i) + text.slice(i + block.length);
}

const abs = (p) => join(root, p);
const read = (p) => readFileSync(abs(p), 'utf8');
function write(p, text) {
  mkdirSync(dirname(abs(p)), { recursive: true });
  writeFileSync(abs(p), text);
}
function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['bin', 'obj', 'node_modules', '.git'].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.cs')) yield p;
  }
}

/** The module names, module orders and schemas the product already has. */
export function scanProduct() {
  const modules = new Set();
  const orders = [];
  const schemas = [];
  for (const p of ['src/Host/App.Api/Program.cs', 'src/Host/App.DbMigrator/Program.cs', 'src/Host/App.Api/App.Api.csproj', 'src/Host/App.DbMigrator/App.DbMigrator.csproj']) {
    if (!existsSync(abs(p))) continue;
    for (const m of read(p).matchAll(/\[module:(\w+)/g)) modules.add(m[1]);
    for (const m of read(p).matchAll(/Trislab\.Modules\.(\w+)/g)) modules.add(m[1]);
  }
  for (const d of ['src/Samples', 'src/Modules']) {
    if (existsSync(abs(d))) for (const e of readdirSync(abs(d), { withFileTypes: true })) if (e.isDirectory()) modules.add(e.name);
  }
  for (const f of walk(abs('src'))) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\[assembly:\s*TrislabModule\([^,]+,\s*(\d+)\)/g)) orders.push(Number(m[1]));
    for (const m of text.matchAll(/const string Schema(?:Name)?\s*=\s*"([^"]+)"/g)) schemas.push(m[1]);
  }
  return { modules: [...modules], orders, schemas };
}

function git(...a) {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}

/** The names a module's paths and templates are made of. */
export function contextOf(name, order) {
  return { name, lower: name.toLowerCase(), order, ns: `Trislab.Modules.${name}`, rt: `src/Modules/${name}/Modules.${name}`,
    ct: `src/Modules/${name}/Modules.${name}.Contracts`, tt: `src/Modules/${name}/${name}.Tests` };
}

/** Everything that can be known before the first file is written. */
export function preflight(opts, verify) {
  const { name } = opts;
  validate(opts, scanProduct());
  if (existsSync(abs(`src/Modules/${name}`))) throw new UserError(`src/Modules/${name} already exists`);
  if (existsSync(abs(`src/Samples/${name}`))) throw new UserError(`a sample is already named ${name}`);
  for (const p of Object.keys(moduleFiles(contextOf(name, opts.order)))) {
    if (existsSync(abs(p))) throw new UserError(`${p} already exists; the script never overwrites a file`);
  }
  for (const [p, anchor] of ANCHORS) {
    if (!existsSync(abs(p))) throw new UserError(`${p} is missing`);
    insertAtAnchor(read(p), anchor, ['x'], p); // throws when the anchor is not there
  }
  if (spawnSync('dotnet', ['--version'], { cwd: root, encoding: 'utf8' }).status !== 0) throw new UserError('the .NET SDK is not installed');
  if (verify) {
    const dirty = git('status', '--porcelain', '--', ...new Set(ANCHORS.map(([p]) => p)), 'src/Tests/Architecture.Tests', 'src/Tests/Integration.Tests');
    if (dirty === null) throw new UserError('--verify needs a git checkout');
    if (dirty.trim()) throw new UserError(`--verify changes and restores files you have not committed; commit or stash them first:\n${dirty.trim()}`);
  }
}

/** The files of a module, by path. */
export function moduleFiles({ name, lower, ns, rt, ct, tt, order }) {
const files = {
  // D-51: the data model of the module, which the script's starting entity fills in. The person replaces it with the
  // agreed model (step 0 of the add-module skill); Architecture.Tests fails a module without the two sections.
  [`src/Modules/${name}/data-model.md`]: `# ${name} data model

The starting point the script generated. Replace it with the model agreed with the person before you build on it
(the add-module skill, step 0). Field names are the shared ones in \`docs/field-names.md\` of tl-framework.

## Entities

### ${name}Item

A starting entity to rename or replace.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| \`Title\` | text | What a person calls the item | yes |
| \`CreatedOnUtc\` | date and time | When the item was created (code: \`CreatedAtUtc\`) | yes |

## Demo data

None yet.
`,
  [`${ct}/Modules.${name}.Contracts.csproj`]: `<Project Sdk="Microsoft.NET.Sdk">

	<PropertyGroup>
		<RootNamespace>${ns}.Contracts</RootNamespace>
		<AssemblyName>${ns}.Contracts</AssemblyName>
		<IsPackable>false</IsPackable>
		<NoWarn>$(NoWarn);S2094</NoWarn>
	</PropertyGroup>

	<ItemGroup>
		<PackageReference Include="Mediator.Abstractions" />
		<PackageReference Include="Trislab.Framework.Shared" />
	</ItemGroup>

</Project>
`,
  [`${ct}/${name}ContractsMarker.cs`]: `namespace ${ns}.Contracts;

/// <summary>
/// Anchor type used to register this assembly with Mediator without
/// taking a dependency on the runtime module.
/// </summary>
public static class ${name}ContractsMarker;
`,
  [`${ct}/Authorization/${name}Permissions.cs`]: `using Trislab.Framework.Shared.Constants;

namespace ${ns}.Contracts.Authorization;

public static class ${name}Permissions
{
    public static class Items
    {
        public const string Resource = "${name}Items";
        public const string View     = $"Permissions.{Resource}.View";
        public const string Create   = $"Permissions.{Resource}.Create";
    }

    public static IReadOnlyList<TrislabPermission> All { get; } =
    [
        new("View ${name} items",   ActionConstants.View,   Items.Resource, IsBasic: true),
        new("Create ${name} items", ActionConstants.Create, Items.Resource),
    ];
}
`,
  [`${ct}/Dtos/${name}ItemDto.cs`]: `namespace ${ns}.Contracts.Dtos;

public sealed record ${name}ItemDto(Guid Id, string Title, DateTime CreatedAtUtc);
`,
  [`${ct}/v1/Items/Create${name}ItemCommand.cs`]: `using Mediator;

namespace ${ns}.Contracts.v1.Items;

public sealed record Create${name}ItemCommand(string Title) : ICommand<Guid>;
`,
  [`${ct}/v1/Items/Get${name}ItemQuery.cs`]: `using ${ns}.Contracts.Dtos;
using Mediator;

namespace ${ns}.Contracts.v1.Items;

public sealed record Get${name}ItemQuery(Guid ItemId) : IQuery<${name}ItemDto>;
`,

  [`${rt}/Modules.${name}.csproj`]: `<Project Sdk="Microsoft.NET.Sdk">

	<PropertyGroup>
		<RootNamespace>${ns}</RootNamespace>
		<AssemblyName>${ns}</AssemblyName>
		<IsPackable>false</IsPackable>
		<!-- ${name}Resources is an intentional empty localizer marker (Localization/${name}Resources.cs). -->
		<NoWarn>$(NoWarn);CA1031;CA1812;CA1859;S3267;S2094</NoWarn>
	</PropertyGroup>

	<ItemGroup>
		<PackageReference Include="Trislab.Framework.Persistence" />
		<PackageReference Include="Trislab.Framework.Web" />
		<ProjectReference Include="..\\Modules.${name}.Contracts\\Modules.${name}.Contracts.csproj" />
	</ItemGroup>

	<ItemGroup>
		<InternalsVisibleTo Include="${name}.Tests" />
	</ItemGroup>

</Project>
`,
  [`${rt}/${name}Module.cs`]: `using Asp.Versioning;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Trislab.Framework.Persistence;
using Trislab.Framework.Shared.Constants;
using Trislab.Framework.Shared.Multitenancy;
using Trislab.Framework.Web.Modules;
using ${ns}.Contracts.Authorization;
using ${ns}.Data;
using ${ns}.Features.v1.Items.Create${name}Item;
using ${ns}.Features.v1.Items.Get${name}Item;

// Order 1000 and up is a product's own module: the framework's modules and the samples load before it.
[assembly: TrislabModule(typeof(${ns}.${name}Module), ${order})]

namespace ${ns};

public sealed class ${name}Module : IModule
{
    /// <summary>Works with and without a tenant catalog; data is stamped with the tenant in both modes.</summary>
    public TenancyModes SupportedTenancyModes => TenancyModes.All;

    public void ConfigureServices(IHostApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        PermissionConstants.Register(${name}Permissions.All);

        builder.Services.AddTrislabDbContext<${name}DbContext>(${name}DbContext.Schema);
        builder.Services.AddScoped<IDbInitializer, ${name}DbInitializer>();

        builder.Services.AddHealthChecks()
            .AddDbContextCheck<${name}DbContext>(
                name: "db:${lower}",
                failureStatus: HealthStatus.Unhealthy);
    }

    public void ConfigureMiddleware(IApplicationBuilder app)
    {
        // No custom middleware needed
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        var versionSet = endpoints.NewApiVersionSet()
            .HasApiVersion(new ApiVersion(1))
            .ReportApiVersions()
            .Build();

        var group = endpoints
            .MapGroup("api/v{version:apiVersion}")
            .WithTags("${name}")
            .WithApiVersionSet(versionSet)
            .RequireAuthorization();

        group.MapCreate${name}ItemEndpoint();
        group.MapGet${name}ItemEndpoint();
    }
}
`,
  [`${rt}/Localization/${name}Resources.cs`]: `namespace ${ns}.Localization;

/// <summary>Marker type binding <c>IStringLocalizer&lt;${name}Resources&gt;</c> to the ${name} JSON catalog.</summary>
public sealed class ${name}Resources;
`,
  [`${rt}/Localization/en-US/${name}Resources.json`]: `{
  "${name}.ItemNotFound": "Item {0} not found."
}
`,
  [`${rt}/Localization/sl-SI/${name}Resources.json`]: `{
  "${name}.ItemNotFound": "Element {0} ni bil najden."
}
`,
  [`${rt}/Domain/${name}Item.cs`]: `using Trislab.Framework.Core.Domain;

namespace ${ns}.Domain;

public sealed class ${name}Item : AggregateRoot<Guid>
{
    public string Title { get; private set; } = default!;
    public DateTime CreatedAtUtc { get; private set; }

    private ${name}Item() { }

    public static ${name}Item Create(string title)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(title);

        return new ${name}Item
        {
            Id = Guid.CreateVersion7(),
            Title = title.Trim(),
            CreatedAtUtc = DateTime.UtcNow,
        };
    }
}
`,
  [`${rt}/Data/${name}DbContext.cs`]: `using Finbuckle.MultiTenant.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Trislab.Framework.Persistence.Context;
using Trislab.Framework.Shared.Multitenancy;
using Trislab.Framework.Shared.Persistence;
using ${ns}.Domain;

namespace ${ns}.Data;

public sealed class ${name}DbContext : BaseDbContext
{
    /// <summary>The schema this module owns; no other module reads or writes it (the module boundary tests check it).</summary>
    public const string Schema = "${lower}";

    public ${name}DbContext(
        ITenantAccessor tenants,
        DbContextOptions<${name}DbContext> options,
        IOptions<DatabaseOptions> settings,
        IHostEnvironment environment) : base(tenants, options, settings, environment) { }

    public DbSet<${name}Item> ${name}Items => Set<${name}Item>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.HasDefaultSchema(Schema);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(${name}DbContext).Assembly);
        // base.OnModelCreating runs LAST: it applies the tenant filter to the configured entities.
        base.OnModelCreating(modelBuilder);
    }
}
`,
  [`${rt}/Data/${name}DbInitializer.cs`]: `using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Trislab.Framework.Persistence;

namespace ${ns}.Data;

public sealed class ${name}DbInitializer(
    ${name}DbContext dbContext,
    ILogger<${name}DbInitializer> logger) : IDbInitializer
{
    public async Task MigrateAsync(CancellationToken cancellationToken)
    {
        if ((await dbContext.Database.GetPendingMigrationsAsync(cancellationToken).ConfigureAwait(false)).Any())
        {
            await dbContext.Database.MigrateAsync(cancellationToken).ConfigureAwait(false);
            logger.LogInformation("[${name}] applied migrations");
        }
    }

    public Task SeedAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
`,
  [`${rt}/Data/Configurations/${name}ItemConfiguration.cs`]: `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain;

namespace ${ns}.Data.Configurations;

public sealed class ${name}ItemConfiguration : IEntityTypeConfiguration<${name}Item>
{
    public void Configure(EntityTypeBuilder<${name}Item> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.ToTable("${name}Items");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.Title).IsRequired().HasMaxLength(160);
        builder.Ignore(x => x.DomainEvents);
    }
}
`,
  [`${rt}/Features/v1/Items/Create${name}Item/Create${name}ItemCommandHandler.cs`]: `using Mediator;
using ${ns}.Contracts.v1.Items;
using ${ns}.Data;
using ${ns}.Domain;

namespace ${ns}.Features.v1.Items.Create${name}Item;

public sealed class Create${name}ItemCommandHandler(${name}DbContext dbContext)
    : ICommandHandler<Create${name}ItemCommand, Guid>
{
    public async ValueTask<Guid> Handle(Create${name}ItemCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var item = ${name}Item.Create(command.Title);
        dbContext.${name}Items.Add(item);
        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return item.Id;
    }
}
`,
  [`${rt}/Features/v1/Items/Create${name}Item/Create${name}ItemCommandValidator.cs`]: `using FluentValidation;
using ${ns}.Contracts.v1.Items;

namespace ${ns}.Features.v1.Items.Create${name}Item;

public sealed class Create${name}ItemCommandValidator : AbstractValidator<Create${name}ItemCommand>
{
    public Create${name}ItemCommandValidator()
    {
        RuleFor(x => x.Title).NotEmpty().MaximumLength(160);
    }
}
`,
  [`${rt}/Features/v1/Items/Create${name}Item/Create${name}ItemEndpoint.cs`]: `using Mediator;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Trislab.Framework.Shared.Identity.Authorization;
using Trislab.Framework.Web.Idempotency;
using ${ns}.Contracts.Authorization;
using ${ns}.Contracts.v1.Items;

namespace ${ns}.Features.v1.Items.Create${name}Item;

public static class Create${name}ItemEndpoint
{
    internal static RouteHandlerBuilder MapCreate${name}ItemEndpoint(this IEndpointRouteBuilder endpoints)
    {
        return endpoints.MapPost("/${lower}/items",
                async (Create${name}ItemCommand command, IMediator mediator, CancellationToken ct) =>
                    TypedResults.Ok(await mediator.Send(command, ct)))
            .WithName("Create${name}Item")
            .WithSummary("Create a ${name} item")
            .RequirePermission(${name}Permissions.Items.Create)
            .WithIdempotency();
    }
}
`,
  [`${rt}/Features/v1/Items/Get${name}Item/Get${name}ItemQueryHandler.cs`]: `using Mediator;
using Microsoft.EntityFrameworkCore;
using Trislab.Framework.Core.Exceptions;
using ${ns}.Contracts.Dtos;
using ${ns}.Contracts.v1.Items;
using ${ns}.Data;
using ${ns}.Localization;

namespace ${ns}.Features.v1.Items.Get${name}Item;

public sealed class Get${name}ItemQueryHandler(${name}DbContext dbContext)
    : IQueryHandler<Get${name}ItemQuery, ${name}ItemDto>
{
    public async ValueTask<${name}ItemDto> Handle(Get${name}ItemQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var item = await dbContext.${name}Items
            .AsNoTracking()
            .FirstOrDefaultAsync(i => i.Id == query.ItemId, cancellationToken)
            .ConfigureAwait(false);

        if (item is null)
        {
            throw new NotFoundException($"Item {query.ItemId} not found.")
                .Localized<${name}Resources>("${name}.ItemNotFound", query.ItemId);
        }

        return new ${name}ItemDto(item.Id, item.Title, item.CreatedAtUtc);
    }
}
`,
  [`${rt}/Features/v1/Items/Get${name}Item/Get${name}ItemEndpoint.cs`]: `using Mediator;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Trislab.Framework.Shared.Identity.Authorization;
using ${ns}.Contracts.Authorization;
using ${ns}.Contracts.v1.Items;

namespace ${ns}.Features.v1.Items.Get${name}Item;

public static class Get${name}ItemEndpoint
{
    internal static RouteHandlerBuilder MapGet${name}ItemEndpoint(this IEndpointRouteBuilder endpoints)
    {
        return endpoints.MapGet("/${lower}/items/{itemId:guid}",
                async (Guid itemId, IMediator mediator, CancellationToken ct) =>
                    TypedResults.Ok(await mediator.Send(new Get${name}ItemQuery(itemId), ct)))
            .WithName("Get${name}Item")
            .WithSummary("Get a ${name} item by id")
            .RequirePermission(${name}Permissions.Items.View);
    }
}
`,

  [`${tt}/${name}.Tests.csproj`]: `<Project Sdk="Microsoft.NET.Sdk">

	<PropertyGroup>
		<OutputType>Exe</OutputType>
		<RootNamespace>${name}.Tests</RootNamespace>
		<AssemblyName>${name}.Tests</AssemblyName>
		<IsPackable>false</IsPackable>
		<IsTestProject>true</IsTestProject>
		<NoWarn>$(NoWarn);CA1515;CA1861;CA1707</NoWarn>
	</PropertyGroup>

	<ItemGroup>
		<PackageReference Include="Microsoft.NET.Test.Sdk" />
		<PackageReference Include="Shouldly" />
		<PackageReference Include="xunit.v3.mtp-off" />
		<PackageReference Include="xunit.runner.visualstudio" />
		<PackageReference Include="coverlet.collector" />
	</ItemGroup>

	<ItemGroup>
		<ProjectReference Include="..\\Modules.${name}\\Modules.${name}.csproj" />
	</ItemGroup>

</Project>
`,
  [`${tt}/GlobalUsings.cs`]: `global using Shouldly;
global using Xunit;
`,
  [`${tt}/${name}ItemTests.cs`]: `using ${ns}.Contracts.v1.Items;
using ${ns}.Data;
using ${ns}.Domain;
using ${ns}.Features.v1.Items.Create${name}Item;

namespace ${name}.Tests;

public sealed class ${name}ItemTests
{
    [Fact]
    public void Create_Should_Trim_The_Title_And_Assign_An_Id()
    {
        var item = ${name}Item.Create("  First  ");

        item.Title.ShouldBe("First");
        item.Id.ShouldNotBe(Guid.Empty);
    }

    [Fact]
    public void Create_Should_Throw_When_The_Title_Is_Blank()
    {
        Should.Throw<ArgumentException>(() => ${name}Item.Create(" "));
    }

    [Fact]
    public void Validator_Should_Reject_An_Empty_Title()
    {
        var result = new Create${name}ItemCommandValidator().Validate(new Create${name}ItemCommand(""));

        result.IsValid.ShouldBeFalse();
    }

    [Fact]
    public void The_Module_Owns_One_Schema_Named_After_It()
    {
        ${name}DbContext.Schema.ShouldBe("${lower}");
    }
}
`,
  [`src/Tests/Integration.Tests/Tests/${name}/${name}TenantIsolationTests.cs`]: `using Integration.Tests.Infrastructure;
using Integration.Tests.Infrastructure.Extensions;

namespace Integration.Tests.Tests.${name};

/// <summary>
/// Cross-TENANT isolation of the ${name} module (made by scripts/add-module.mjs). An item created in one tenant is
/// invisible to the other: fetching it by its id answers 404, never the other tenant's data. The DbContext gets the
/// tenant filter from BaseDbContext; this test proves it end to end. Keep it when you change the module.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class ${name}TenantIsolationTests
{
    private const string BasePath = "/api/v1/${lower}/items";
    private readonly AuthHelper _auth;

    public ${name}TenantIsolationTests(TrislabWebApplicationFactory factory)
    {
        _auth = new AuthHelper(factory);
    }

    [Fact]
    public async Task Get_Should_Return404_For_An_Item_Of_Another_Tenant_In_Both_Directions()
    {
        using var rootClient = await _auth.CreateRootAdminClientAsync();
        var uniqueId = Guid.NewGuid().ToString("N")[..8];
        using var otherClient = await ProvisionTenantClientAsync(rootClient, $"${lower}-iso-{uniqueId}");

        var rootItemId = await CreateAsync(rootClient, $"Root-{uniqueId}");
        var otherItemId = await CreateAsync(otherClient, $"Other-{uniqueId}");

        using var ownRoot = await rootClient.GetAsync($"{BasePath}/{rootItemId}");
        using var ownOther = await otherClient.GetAsync($"{BasePath}/{otherItemId}");
        ownRoot.StatusCode.ShouldBe(HttpStatusCode.OK);
        ownOther.StatusCode.ShouldBe(HttpStatusCode.OK);

        using var otherReadsRoot = await otherClient.GetAsync($"{BasePath}/{rootItemId}");
        using var rootReadsOther = await rootClient.GetAsync($"{BasePath}/{otherItemId}");
        otherReadsRoot.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        rootReadsOther.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await otherReadsRoot.Content.ReadAsStringAsync()).ShouldNotContain($"Root-{uniqueId}");
    }

    private static async Task<Guid> CreateAsync(HttpClient client, string title)
    {
        using var response = await client.PostAsJsonAsync(BasePath, new { title });
        response.StatusCode.ShouldBe(HttpStatusCode.OK, $"setup failed to create an item: {await response.Content.ReadAsStringAsync()}");
        return await response.DeserializeAsync<Guid>();
    }

    private async Task<HttpClient> ProvisionTenantClientAsync(HttpClient rootClient, string tenantId)
    {
        var adminEmail = $"{tenantId}-admin@tenant.com";
        var created = await rootClient.PostAsJsonAsync(TestConstants.TenantsBasePath, new
        {
            id = tenantId,
            name = $"Tenant {tenantId}",
            connectionString = (string?)null,
            adminEmail,
            adminPassword = TestConstants.DefaultPassword,
            issuer = $"{tenantId}.issuer",
        });
        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync());
        await TenantProvisioningWait.WaitForProvisioningAsync(rootClient, tenantId);

        for (int attempt = 1; attempt < 30; attempt++)
        {
            try
            {
                return await _auth.CreateAuthenticatedClientAsync(adminEmail, TestConstants.DefaultPassword, tenantId);
            }
            catch (HttpRequestException)
            {
                await Task.Delay(1000);
            }
        }

        return await _auth.CreateAuthenticatedClientAsync(adminEmail, TestConstants.DefaultPassword, tenantId);
    }
}
`,
};
  return files;
}

// ---- registration ---------------------------------------------------------------------------------------------

/** What `register` writes, per file: the inserted block, to take out again exactly. */
function register(c) {
  const { name, ns } = c;
  const mediator = [`typeof(${ns}.Contracts.${name}ContractsMarker),`, `typeof(${ns}.${name}Module),`];
  const assembly = [`typeof(${ns}.${name}Module).Assembly,`];
  const rtRef = `..\\..\\Modules\\${name}\\Modules.${name}\\Modules.${name}.csproj`;
  const ctRef = `..\\..\\Modules\\${name}\\Modules.${name}.Contracts\\Modules.${name}.Contracts.csproj`;
  const lines = {
    'src/Host/App.Api/Program.cs [product-modules:mediator]': mediator,
    'src/Host/App.DbMigrator/Program.cs [product-modules:mediator]': mediator,
    'src/Host/App.Api/Program.cs [product-modules:assemblies]': assembly,
    'src/Host/App.DbMigrator/Program.cs [product-modules:assemblies]': assembly,
    'src/Host/App.Api/App.Api.csproj [product-modules]': [`<ProjectReference Include="${rtRef}" />`, `<ProjectReference Include="${ctRef}" />`],
    'src/Host/App.DbMigrator/App.DbMigrator.csproj [product-modules]': [`<ProjectReference Include="${rtRef}" />`, `<ProjectReference Include="${ctRef}" />`],
    'src/App.slnx [product-modules]': [
      `<Folder Name="/Modules/${name}/">`,
      `  <Project Path="Modules/${name}/Modules.${name}.Contracts/Modules.${name}.Contracts.csproj" />`,
      `  <Project Path="Modules/${name}/Modules.${name}/Modules.${name}.csproj" />`,
      `  <Project Path="Modules/${name}/${name}.Tests/${name}.Tests.csproj" />`,
      `</Folder>`,
    ],
  };
  const inserted = [];
  for (const [key, l] of Object.entries(lines)) {
    const [p, anchor] = key.split(' ');
    const r = insertAtAnchor(read(p), anchor, l, p);
    write(p, r.text);
    inserted.push({ path: p, block: r.block, after: r.text });
  }
  return inserted;
}

function run(cmd, cmdArgs, quiet = false, env = {}, expectTests = false) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', shell: false, maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (r.error) throw new UserError(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) {
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n').filter((l) => /error|fail|Failed|Passed!/i.test(l)).slice(-25).join('\n');
    console.error(out || `${cmd} ${cmdArgs.join(' ')} failed`);
    throw new UserError(`${cmd} ${cmdArgs.slice(0, 2).join(' ')} failed`);
  }
  if (expectTests && !/Passed!\s+-\s+Failed:\s+0,\s+Passed:\s+[1-9]/.test(r.stdout ?? '')) {
    throw new UserError(`${cmd} ${cmdArgs.slice(0, 2).join(' ')} ran no passing test: a test that is skipped or not found is a failure here`);
  }
  if (!quiet) {
    const tail = `${r.stdout ?? ''}`.split('\n').filter((l) => /Passed!|Warn|Build succeeded/.test(l)).slice(-3).join('\n');
    if (tail) console.log(tail);
  }
}

// ---- main --------------------------------------------------------------------------------------------------------

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`add-module: ${e.message}`);
    return 1;
  }
  if (!opts.name || opts.flags.has('help')) {
    console.log('Usage: node scripts/add-module.mjs <Name> [--order <n>] [--no-migration] [--verify [--skip-integration]]');
    return opts.name ? 0 : 1;
  }
  const { name, order, flags } = opts;
  const verify = flags.has('verify');
  const c = contextOf(name, order);

  try {
    preflight(opts, verify);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    console.error(`add-module: ${e.message}`);
    return 1;
  }

  const files = moduleFiles(c);
  let inserted = [];
  let done = false;
  const undo = () => {
    if (done) return;
    done = true;
    // Take out exactly what was added: the module's files, and each inserted block of the hosts. A file you changed
    // since is left as it is, and named.
    for (const { path, block } of inserted) {
      const back = removeBlock(read(path), block);
      if (back === null) console.error(`add-module: could not take the lines out of ${path} (changed since); remove the ${name} lines by hand`);
      else write(path, back);
    }
    for (const d of [`src/Modules/${name}`, `src/Tests/Integration.Tests/Tests/${name}`]) {
      try {
        if (existsSync(abs(d))) rmSync(abs(d), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (e) {
        console.error(`add-module: could not delete ${d} (${e.message}); delete it by hand`);
        process.exitCode = 1;
      }
    }
    console.log(`add-module: ${verify ? 'verify run' : 'failed run'}: what the script added is taken out`);
  };
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      console.error(`add-module: ${sig}: taking back what was added`);
      undo();
      process.exit(130);
    });
  }

  let ok = false;
  try {
    for (const [p, text] of Object.entries(files)) write(p, text);
    inserted = register(c);
    console.log(`add-module: created src/Modules/${name} (${Object.keys(files).length} files), registered in App.Api and App.DbMigrator, order ${order}`);

    if (!flags.has('no-migration') || verify) {
      run('dotnet', ['build', 'src/App.slnx', '--nologo', '-v', 'q']);
      run('dotnet', ['tool', 'restore'], true);
      run('dotnet', ['ef', 'migrations', 'add', 'Baseline', '--project', `${c.rt}/Modules.${name}.csproj`,
        '--startup-project', 'src/Host/App.Api/App.Api.csproj', '--context', `${name}DbContext`, '--output-dir', 'Migrations', '--no-build'], true,
        // design time only: dotnet ef builds the model and connects to nothing
        { DatabaseOptions__ConnectionString: 'Host=localhost;Database=design;Username=design;Password=design' });
      // EF 11 names the class `_<timestamp>_Baseline`, which the analyzers reject (CA1707, S101): name it `Baseline`,
      // like the samples. The migration id in the [Migration] attribute keeps the timestamp.
      for (const f of readdirSync(abs(`${c.rt}/Migrations`)).filter((n) => /^\d+_Baseline(\.Designer)?\.cs$/.test(n))) {
        const p = `${c.rt}/Migrations/${f}`;
        write(p, read(p).replace(/_\d{14}_Baseline(?!")/g, 'Baseline'));
      }
      console.log(`add-module: first migration Baseline created in ${c.rt}/Migrations`);
    }
    if (verify) {
      run('dotnet', ['test', `${c.tt}/${name}.Tests.csproj`, '--nologo', '-v', 'q']);
      run('dotnet', ['test', 'src/Tests/Architecture.Tests/Architecture.Tests.csproj', '--nologo', '-v', 'q']);
      if (!flags.has('skip-integration')) {
        // The tenant isolation test of the new module: needs Docker (Testcontainers), like every integration test.
        // It must run and pass: no Docker, or no test found, fails the run (--skip-integration is for a machine without Docker).
        if (spawnSync('docker', ['info'], { cwd: root, encoding: 'utf8' }).status !== 0) throw new UserError('Docker is not running: the tenant isolation test needs it (or pass --skip-integration)');
        run('dotnet', ['test', 'src/Tests/Integration.Tests/Integration.Tests.csproj', '--nologo', '-v', 'q', '--filter', `FullyQualifiedName~${name}TenantIsolationTests`], false, {}, true);
      }
      console.log(`add-module: verified ${name}: its tests, Architecture.Tests (module boundary tests included)${flags.has('skip-integration') ? '' : ' and its tenant isolation test'} pass`);
    }
    ok = true;
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e.stack ?? String(e));
    else console.error(`add-module: ${e.message}`);
  } finally {
    if (verify || !ok) undo();
  }
  if (!ok) return 1;
  if (!verify) console.log('Next: add the module to the front end if it needs pages, then `node scripts/affected-tests.mjs`. Boundaries: docs/modules.md.');
  return process.exitCode ?? 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2)) || process.exitCode || 0;
}
