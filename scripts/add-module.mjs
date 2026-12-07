#!/usr/bin/env node
// Adds a product module to the host: `node scripts/add-module.mjs <Name>`.
//
// Creates src/Modules/<Name>/ (runtime, Contracts, tests) with its own schema, one entity with a create and a get
// endpoint, permissions, the localization catalog and the first migration `Baseline`; adds the projects to
// src/App.slnx and registers the module in the host and the migrator at the `[product-modules]` anchors.
// Module order 1000 and up is a product's own (the framework's modules and the samples stay below).
//
//   node scripts/add-module.mjs Invoices            add the module, build, create the migration
//   node scripts/add-module.mjs Invoices --no-migration
//   node scripts/add-module.mjs Sample --verify     CI: add a throw-away module, build it, run its tests and
//                                                   Architecture.Tests, then put every file back (see docs/modules.md)
//
// Needs the .NET SDK and PACKAGES_TOKEN (the Trislab packages). Prints a summary and the errors, never a dump.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--'));
const flag = (f) => args.includes(`--${f}`);

if (!name || flag('help')) {
  console.log('Usage: node scripts/add-module.mjs <Name> [--no-migration] [--verify] [--order <n>]');
  process.exit(name ? 0 : 1);
}
if (!/^[A-Z][A-Za-z0-9]{2,}$/.test(name)) fail(`"${name}" is not a PascalCase module name (3 letters or more, no dots)`);
const orderIx = args.indexOf('--order');
const order = orderIx >= 0 ? Number(args[orderIx + 1]) : 1000;
if (!Number.isInteger(order) || order < 1000) fail('--order must be a whole number from 1000 up (a product\'s own modules)');

const lower = name.toLowerCase();
const dir = `src/Modules/${name}`;
const rt = `${dir}/Modules.${name}`;
const ct = `${dir}/Modules.${name}.Contracts`;
const tt = `${dir}/${name}.Tests`;
const ns = `Trislab.Modules.${name}`;

function fail(msg) {
  console.error(`add-module: ${msg}`);
  process.exit(1);
}
const abs = (p) => join(root, p);
function read(p) { return readFileSync(abs(p), 'utf8'); }
function write(p, text) {
  mkdirSync(dirname(abs(p)), { recursive: true });
  writeFileSync(abs(p), text);
}
function run(cmd, cmdArgs, quiet = false, env = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', shell: false, maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (r.error) fail(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) {
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n').filter((l) => /error|fail|Failed|Passed!/i.test(l)).slice(-25).join('\n');
    console.error(out || `${cmd} ${cmdArgs.join(' ')} failed`);
    throw new Error(`${cmd} ${cmdArgs.slice(0, 2).join(' ')} failed`);
  }
  if (!quiet) {
    const tail = `${r.stdout ?? ''}`.split('\n').filter((l) => /Passed!|Warn|Build succeeded/.test(l)).slice(-3).join('\n');
    if (tail) console.log(tail);
  }
}

// ---- files of the module -------------------------------------------------------------------------------------

const files = {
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
};

// ---- registration ---------------------------------------------------------------------------------------------

/** Insert `lines` before the line holding `anchor`, with that line's indentation. Returns false when already there. */
function insertBefore(path, anchor, lines, marker) {
  let text = read(path);
  if (text.includes(marker)) return;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lineRe = new RegExp(`^([ \\t]*)[^\\r\\n]*${anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\r\\n]*$`, 'm');
  const m = lineRe.exec(text);
  if (!m) fail(`${path} has no "${anchor}" anchor; restore it from the template (docs/modules.md)`);
  const indent = m[1];
  text = text.slice(0, m.index) + lines.map((l) => `${indent}${l}${eol}`).join('') + text.slice(m.index);
  write(path, text);
}

function register() {
  const mediator = [
    `typeof(${ns}.Contracts.${name}ContractsMarker),`,
    `typeof(${ns}.${name}Module),`,
  ];
  const assembly = [`typeof(${ns}.${name}Module).Assembly,`];
  const rt_ref = `..\\..\\Modules\\${name}\\Modules.${name}\\Modules.${name}.csproj`;
  const ct_ref = `..\\..\\Modules\\${name}\\Modules.${name}.Contracts\\Modules.${name}.Contracts.csproj`;
  for (const host of ['App.Api', 'App.DbMigrator']) {
    const prog = `src/Host/${host}/Program.cs`;
    insertBefore(prog, '[product-modules:mediator]', mediator, `${ns}.Contracts.${name}ContractsMarker`);
    insertBefore(prog, '[product-modules:assemblies]', assembly, `typeof(${ns}.${name}Module).Assembly`);
    insertBefore(`src/Host/${host}/${host}.csproj`, '[product-modules]', [
      `<ProjectReference Include="${rt_ref}" />`,
      `<ProjectReference Include="${ct_ref}" />`,
    ], `Modules.${name}.csproj`);
  }
  insertBefore('src/App.slnx', '[product-modules]', [
    `<Folder Name="/Modules/${name}/">`,
    `  <Project Path="Modules/${name}/Modules.${name}.Contracts/Modules.${name}.Contracts.csproj" />`,
    `  <Project Path="Modules/${name}/Modules.${name}/Modules.${name}.csproj" />`,
    `  <Project Path="Modules/${name}/${name}.Tests/${name}.Tests.csproj" />`,
    `</Folder>`,
  ], `Modules/${name}/`);
}

// ---- main --------------------------------------------------------------------------------------------------------

const touched = ['src/Host/App.Api/Program.cs', 'src/Host/App.DbMigrator/Program.cs', 'src/Host/App.Api/App.Api.csproj',
  'src/Host/App.DbMigrator/App.DbMigrator.csproj', 'src/App.slnx'];
const verify = flag('verify');
const backup = new Map(touched.map((p) => [p, read(p)]));

if (existsSync(abs(dir))) fail(`${dir} already exists`);
if (existsSync(abs(`src/Samples/${name}`))) fail(`a sample is already named ${name}`);

let ok = false;
try {
  for (const [p, text] of Object.entries(files)) write(p, text);
  register();
  console.log(`add-module: created ${dir} (${Object.keys(files).length} files), registered in App.Api and App.DbMigrator, order ${order}`);

  if (!flag('no-migration') || verify) {
    run('dotnet', ['build', 'src/App.slnx', '--nologo', '-v', 'q']);
    run('dotnet', ['tool', 'restore'], true);
    run('dotnet', ['ef', 'migrations', 'add', 'Baseline', '--project', `${rt}/Modules.${name}.csproj`,
      '--startup-project', 'src/Host/App.Api/App.Api.csproj', '--context', `${name}DbContext`, '--output-dir', 'Migrations', '--no-build'], true,
      // design time only: dotnet ef builds the model and connects to nothing
      { DatabaseOptions__ConnectionString: 'Host=localhost;Database=design;Username=design;Password=design' });
    // EF 11 names the class `_<timestamp>_Baseline`, which the analyzers reject (CA1707, S101): name it `Baseline`,
    // like the samples. The migration id in the [Migration] attribute keeps the timestamp.
    for (const f of readdirSync(abs(`${rt}/Migrations`)).filter((n) => /^\d+_Baseline(\.Designer)?\.cs$/.test(n))) {
      const p = `${rt}/Migrations/${f}`;
      write(p, read(p).replace(/_\d{14}_Baseline(?!")/g, 'Baseline'));
    }
    console.log(`add-module: first migration Baseline created in ${rt}/Migrations`);
  }
  if (verify) {
    run('dotnet', ['test', `${tt}/${name}.Tests.csproj`, '--nologo', '-v', 'q']);
    run('dotnet', ['test', 'src/Tests/Architecture.Tests/Architecture.Tests.csproj', '--nologo', '-v', 'q']);
    console.log(`add-module: verified ${name}: its tests and Architecture.Tests (module boundary tests included) pass`);
  }
  ok = true;
} catch (e) {
  console.error(`add-module: ${e.message}`);
} finally {
  if (verify || !ok) {
    // Put every file back: a verify run leaves the working tree as it found it; a failed add leaves nothing half-done.
    for (const [p, text] of backup) write(p, text);
    if (existsSync(abs(dir))) rmSync(abs(dir), { recursive: true, force: true });
    console.log(`add-module: ${verify ? 'verify run' : 'failed run'}: files put back`);
  }
}
if (!ok) process.exit(1);
if (!verify) {
  console.log(`Next: add the module to the front end if it needs pages, then \`node scripts/affected-tests.mjs\`. Boundaries: docs/modules.md.`);
}
