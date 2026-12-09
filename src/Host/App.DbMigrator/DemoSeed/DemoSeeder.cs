using System.Globalization;
using Finbuckle.MultiTenant;
using Finbuckle.MultiTenant.Abstractions;
using Trislab.Framework.Shared.Constants;
using Trislab.Framework.Shared.Identity.Claims;
using Trislab.Framework.Shared.Multitenancy;
using Trislab.Modules.SubscriptionsUsage.Contracts; // [module:SubscriptionsUsage]
using Trislab.Modules.SubscriptionsUsage.Data; // [module:SubscriptionsUsage]
using Trislab.Modules.SubscriptionsUsage.Domain; // [module:SubscriptionsUsage]
using Trislab.Modules.Catalog; // [module:Catalog]
using Trislab.Modules.Catalog.Contracts.Authorization; // [module:Catalog]
using Trislab.Modules.Catalog.Data; // [module:Catalog]
using Trislab.Modules.Catalog.Domain; // [module:Catalog]
using Trislab.Modules.Chat.Data; // [module:Chat]
using Trislab.Modules.Chat.Domain; // [module:Chat]
using Trislab.Modules.Identity.Contracts.Authorization;
using Trislab.Modules.Identity.Data;
using Trislab.Modules.Identity.Domain;
using Trislab.Modules.Multitenancy.Contracts;
using Trislab.Modules.Multitenancy.Data;
using Trislab.Modules.Multitenancy.Provisioning;
using Trislab.Modules.Parties.Contracts.Authorization; // [module:Parties]
using Trislab.Modules.InvoiceDocuments.Contracts.Authorization; // [module:InvoiceDocuments]
using Trislab.Modules.Parties.Data; // [module:Parties]
using Trislab.Modules.Tickets.Contracts.Authorization; // [module:Tickets]
using Trislab.Modules.Tickets.Contracts.Dtos; // [module:Tickets]
using Trislab.Modules.Tickets.Data; // [module:Tickets]
using Trislab.Modules.Tickets.Domain; // [module:Tickets]
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace App.DbMigrator.DemoSeed;

/// <summary>
/// Owns the "rich demo content" that the dev environment needs to feel lived-in:
/// the <c>trislab</c> and <c>example</c> tenants, their demo users, custom roles,
/// catalog content, tickets, and chat. Invoked by the migrator's
/// <c>seed-demo</c> verb — never by the API runtime.
///
/// Idempotent: every step checks before writing, so re-running the verb
/// against an already-seeded database is a no-op.
///
/// Naming: pre-2026-05-17 this lived in the API as <c>DevDataSeeder</c>
/// (a hosted service) — moved here so the API no longer mutates data on
/// startup, matching the same principle that pulled migrations out into
/// this project. See <c>docs/superpowers/specs/2026-05-14-remove-api-auto-migration-design.md</c>.
/// </summary>
internal sealed class DemoSeeder
{
    private readonly IServiceProvider _services;
    private readonly IConfiguration _config;
    private readonly ILogger<DemoSeeder> _logger;
    private string _sharedPassword = string.Empty;

#pragma warning disable S2068 // Justification: the public demo password, shown on the dashboard's demo sign-in; SEED_DEMO never runs where real data is.
    private const string DefaultDemoPassword = "123qweASD1qasw2#ED";
#pragma warning restore S2068

    public static readonly DemoTenant Trislab = new(
        Id: "trislab",
        Name: "Trislab",
        AdminEmail: "admin@trislab.com",
        Issuer: "tl.demo.trislab",
        PlanKey: "pro-annual");

    public static readonly DemoTenant Example = new(
        Id: "example",
        Name: "Example",
        AdminEmail: "admin@example.com",
        Issuer: "tl.demo.example",
        PlanKey: "free");

    public DemoSeeder(IServiceProvider services, IConfiguration config, ILogger<DemoSeeder> logger)
    {
        _services = services;
        _config = config;
        _logger = logger;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        // Sourced from configuration so the demo credential isn't hard-coded.
        // Defaults to the password the dashboard's demo sign-in shows (DEMO_PASSWORD in
        // clients/dashboard/src/pages/login.demo-accounts.ts); it is public by design.
        _sharedPassword = _config["Seed:DemoPassword"] ?? DefaultDemoPassword;

        await EnsureDemoTenantsExistAsync(cancellationToken).ConfigureAwait(false);
        await SeedRootAdminAsync(cancellationToken).ConfigureAwait(false);

        foreach (var demo in new[] { Trislab, Example })
        {
            await SeedTenantSubscriptionAsync(demo, cancellationToken).ConfigureAwait(false); // [module:SubscriptionsUsage]
            await SeedCatalogPlanLimitAsync(demo, cancellationToken).ConfigureAwait(false); // [module:Catalog]
            await SeedTenantUsersAsync(demo, cancellationToken).ConfigureAwait(false);
            await SeedTenantCatalogAsync(demo, cancellationToken).ConfigureAwait(false); // [module:Catalog]
            await SeedTenantTicketsAsync(demo, cancellationToken).ConfigureAwait(false); // [module:Tickets]
            await SeedTenantChatAsync(demo, cancellationToken).ConfigureAwait(false); // [module:Chat]
            await SeedTenantPartiesAsync(demo, cancellationToken).ConfigureAwait(false); // [module:Parties]
            await SeedTenantInvoiceDocumentsAsync(demo, cancellationToken).ConfigureAwait(false); // [module:InvoiceDocuments]
        }

        if (_logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation(
                "[demo-seed] complete · root admin + {Trislab} + {Example} populated with users / catalog / tickets / chat",
                Trislab.Id, Example.Id);
        }
    }

    // ─── Tenant provisioning ────────────────────────────────────────────

    /// <summary>
    /// Adds the demo tenants to the catalog if missing, then walks them through
    /// the same <see cref="ITenantService"/> migrate + seed path the runtime
    /// uses. The provisioning service inside the migrator falls back to inline
    /// execution because Hangfire isn't running here — we get a synchronous
    /// "tenant is ready" before this method returns.
    /// </summary>
    private async Task EnsureDemoTenantsExistAsync(CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenantService = scope.ServiceProvider.GetRequiredService<ITenantService>();
        var tenantDb = scope.ServiceProvider.GetRequiredService<TenantDbContext>();

        foreach (var demo in new[] { Trislab, Example })
        {
            var existing = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
            if (existing is null)
            {
                if (_logger.IsEnabled(LogLevel.Information))
                {
                    _logger.LogInformation("[demo-seed] creating tenant '{TenantId}'", demo.Id);
                }
                var tenant = new AppTenantInfo(demo.Id, demo.Name, connectionString: string.Empty, demo.AdminEmail, demo.Issuer);
                tenant.SetValidity(DateTime.UtcNow.AddYears(1));
                await tenantDb.TenantInfo.AddAsync(tenant, cancellationToken).ConfigureAwait(false);
                await tenantDb.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
                existing = tenant;
            }

            // Same per-tenant path the migrator's apply verb uses. The Identity initializer creates
            // the tenant admin, while Catalog/Tickets/Chat initializers are no-ops today.
            await tenantService.MigrateTenantAsync(existing, cancellationToken).ConfigureAwait(false);
            await tenantService.SeedTenantAsync(existing, cancellationToken).ConfigureAwait(false);

            await EnsureProvisioningRecordAsync(tenantDb, demo.Id, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Demo tenants are migrated + seeded inline above, bypassing the provisioning
    /// pipeline — so no <see cref="TenantProvisioning"/> row exists and the admin
    /// Provisioning panel would 404. Record a completed run (all steps done) so the
    /// panel shows a real "Completed" history instead. Idempotent: skips if a row
    /// already exists for the tenant.
    /// </summary>
    private static async Task EnsureProvisioningRecordAsync(TenantDbContext tenantDb, string tenantId, CancellationToken cancellationToken)
    {
        var alreadyTracked = await tenantDb.Set<TenantProvisioning>()
            .AnyAsync(p => p.TenantId == tenantId, cancellationToken)
            .ConfigureAwait(false);
        if (alreadyTracked)
        {
            return;
        }

        var provisioning = new TenantProvisioning(tenantId, Guid.NewGuid().ToString());
        foreach (var step in Enum.GetValues<TenantProvisioningStepName>())
        {
            var stepEntity = new TenantProvisioningStep(provisioning.Id, step);
            stepEntity.MarkRunning();
            stepEntity.MarkCompleted();
            provisioning.Steps.Add(stepEntity);
        }
        provisioning.MarkCompleted();

        tenantDb.Add(provisioning);
        await tenantDb.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    // [module:SubscriptionsUsage:begin]
    // ─── Subscription ──────────────────────────────────────────────────

    /// <summary>
    /// Attaches an active billing <see cref="Subscription"/> to the demo tenant so the dashboard's
    /// PLAN / subscription cards are populated out of the box. The real tenant-create path drives this
    /// via <c>TenantSubscribedIntegrationEvent</c>, but demo tenants are provisioned inline (see
    /// <see cref="EnsureDemoTenantsExistAsync"/>) and never publish it — so we write the row directly.
    ///
    /// Paid plans also get an issued term invoice, matching the real flow. It's written directly
    /// rather than via <c>IBillingService</c> so we don't publish <c>InvoiceIssuedIntegrationEvent</c>
    /// — the one-shot migrator has no outbox dispatcher and demo seeding shouldn't fire
    /// notifications/emails. The subscription's term is aligned to the tenant's <c>ValidUpto</c> so the
    /// dashboard's term matches the enforced validity window.
    ///
    /// Idempotent: skips when the tenant already has an active subscription.
    /// </summary>
    private async Task SeedTenantSubscriptionAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        // BillingDbContext is NOT tenant-filtered (TenantId is an explicit column), so no Finbuckle
        // context juggling is required — we scope by TenantId directly.
        var billingDb = scope.ServiceProvider.GetRequiredService<BillingDbContext>();

        var plan = await billingDb.Plans
            .FirstOrDefaultAsync(p => p.Key == demo.PlanKey && p.IsActive, cancellationToken)
            .ConfigureAwait(false);
        if (plan is null)
        {
            if (_logger.IsEnabled(LogLevel.Warning))
            {
                _logger.LogWarning(
                    "[demo-seed] [{Tenant}] plan '{PlanKey}' not found — skipping subscription", demo.Id, demo.PlanKey);
            }
            return;
        }

        // Reuse the existing active subscription's term if present so re-runs don't re-subscribe but
        // still backfill a missing invoice, otherwise start fresh aligned to the tenant's ValidUpto.
        var existing = await billingDb.Subscriptions
            .FirstOrDefaultAsync(s => s.TenantId == demo.Id && s.Status == SubscriptionStatus.Active, cancellationToken)
            .ConfigureAwait(false);

        var startUtc = existing?.StartUtc ?? DateTime.UtcNow;
        var endUtc = existing?.EndUtc ?? DateTime.SpecifyKind(tenant.ValidUpto, DateTimeKind.Utc);

        if (existing is null)
        {
            billingDb.Subscriptions.Add(Subscription.Create(demo.Id, plan.Id, startUtc, endUtc));
            if (_logger.IsEnabled(LogLevel.Information))
            {
                _logger.LogInformation(
                    "[demo-seed] [{Tenant}] subscribed to plan '{PlanKey}' (term ends {End:o})",
                    demo.Id, plan.Key, endUtc);
            }
        }

        // Paid plans get an issued term invoice (like real CreateTenant), written directly so no InvoiceIssuedIntegrationEvent fires
        // (no outbox dispatcher; seeding mustn't email). Idempotent on invoice number; free plans (term price 0) get none, as in production.
        if (plan.TermPrice.Amount > 0m)
        {
            var invoiceNumber = string.Create(
                CultureInfo.InvariantCulture, $"SUB-{startUtc:yyyyMM}-{demo.Id.ToUpperInvariant()}");
            var invoiceExists = await billingDb.Invoices
                .AnyAsync(i => i.TenantId == demo.Id && i.InvoiceNumber == invoiceNumber, cancellationToken)
                .ConfigureAwait(false);
            if (!invoiceExists)
            {
                var invoice = Invoice.CreateDraft(
                    demo.Id, invoiceNumber, startUtc.Year, startUtc.Month, plan.Currency,
                    InvoicePurpose.Subscription, startUtc, endUtc);
                invoice.AddLineItem(
                    InvoiceLineItemKind.BaseFee,
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"{plan.Name} — {plan.Interval} subscription ({startUtc:yyyy-MM-dd} to {endUtc:yyyy-MM-dd})"),
                    1m,
                    plan.TermPrice.Amount);
                invoice.Issue();
                billingDb.Invoices.Add(invoice);
                if (_logger.IsEnabled(LogLevel.Information))
                {
                    _logger.LogInformation(
                        "[demo-seed] [{Tenant}] issued term invoice {InvoiceNumber} ({Amount} {Currency})",
                        demo.Id, invoiceNumber, plan.TermPrice, plan.Currency);
                }
            }
        }

        await billingDb.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    // [module:SubscriptionsUsage:end]

    // [module:Catalog:begin]
    // ─── Plan limits of the sample meter ────────────────────────────────

    /// <summary>The demo limit of catalog products per demo plan: the free plan stops soon, the paid ones later.</summary>
    private static readonly Dictionary<string, long> CatalogProductLimits = new(StringComparer.Ordinal)
    {
        ["free"] = 12,
        ["pro"] = 50,
        ["pro-annual"] = 100,
    };

    /// <summary>
    /// Gives the demo plans a limit for the Catalog sample's meter (<see cref="CatalogProductsMeter"/>), so the dashboard's
    /// plan limits show something and a demo tenant can reach its limit. Plans are shared, so the limit is set once per
    /// plan; a plan that already has a limit for the meter (root changed it) keeps it. Idempotent.
    /// </summary>
    private async Task SeedCatalogPlanLimitAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        if (!CatalogProductLimits.TryGetValue(demo.PlanKey, out var limit)) return;

        using var scope = _services.CreateScope();
        var billingDb = scope.ServiceProvider.GetRequiredService<BillingDbContext>();

        var plan = await billingDb.Plans
            .FirstOrDefaultAsync(p => p.Key == demo.PlanKey && p.IsActive, cancellationToken)
            .ConfigureAwait(false);
        if (plan is null || plan.FindLimit(CatalogProductsMeter.MeterKey) is not null) return;

        plan.SetLimits([.. plan.Limits, new PlanLimit(CatalogProductsMeter.MeterKey, limit, null)]);
        await billingDb.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        if (_logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation(
                "[demo-seed] plan '{PlanKey}' limited to {Limit} catalog products", plan.Key, limit);
        }
    }
    // [module:Catalog:end]

    // ─── Users + roles ─────────────────────────────────────────────────

    private async Task SeedRootAdminAsync(CancellationToken cancellationToken)
    {
        var rootTenant = new AppTenantInfo(
            id: MultitenancyConstants.Root.Id,
            name: MultitenancyConstants.Root.Name,
            connectionString: string.Empty,
            adminEmail: MultitenancyConstants.Root.EmailAddress,
            issuer: MultitenancyConstants.Root.Issuer);

        await SeedUsersInTenantAsync(rootTenant, BuildRootUsers(), [], cancellationToken).ConfigureAwait(false);
    }

    private async Task SeedTenantUsersAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        var users = demo.Id == Trislab.Id ? BuildTrislabUsers() : BuildExampleUsers();
        var customRoles = demo.Id == Trislab.Id ? BuildTrislabCustomRoles() : Array.Empty<DemoRole>();
        await SeedUsersInTenantAsync(tenant, users, customRoles, cancellationToken).ConfigureAwait(false);
    }

    private async Task SeedUsersInTenantAsync(
        AppTenantInfo tenant,
        IReadOnlyList<DemoUser> users,
        IReadOnlyList<DemoRole> customRoles,
        CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<TrislabUser>>();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<TrislabRole>>();
        var context = scope.ServiceProvider.GetRequiredService<IdentityDbContext>();
        var hasher = new PasswordHasher<TrislabUser>();

        foreach (var demoRole in customRoles)
        {
            var role = await roleManager.FindByNameAsync(demoRole.Name).ConfigureAwait(false);
            if (role is null)
            {
                role = new TrislabRole(demoRole.Name, demoRole.Description);
                await roleManager.CreateAsync(role).ConfigureAwait(false);
                if (_logger.IsEnabled(LogLevel.Information))
                {
                    _logger.LogInformation("[demo-seed] [{Tenant}] created custom role '{Role}'", tenant.Id, demoRole.Name);
                }
            }

            var existingClaims = await roleManager.GetClaimsAsync(role).ConfigureAwait(false);
            foreach (var permission in demoRole.Permissions)
            {
                if (existingClaims.Any(c => c.Type == ClaimConstants.Permission && c.Value == permission))
                {
                    continue;
                }
                context.RoleClaims.Add(new TrislabRoleClaim
                {
                    RoleId = role.Id,
                    ClaimType = ClaimConstants.Permission,
                    ClaimValue = permission,
                    CreatedBy = "DemoSeeder",
                    CreatedOn = DateTimeOffset.UtcNow,
                });
            }
            await context.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        }

        foreach (var demoUser in users)
        {
            // Users are global: FindByEmailAsync sees only the members of this tenant. An account without a
            // membership here (seeded into another tenant, or by an earlier run that stopped) is reused.
            var existing = await userManager.FindByEmailAsync(demoUser.Email).ConfigureAwait(false);
            if (existing is null)
            {
                var normalizedEmail = demoUser.Email.ToUpperInvariant();
                existing = await context.Users.IgnoreQueryFilters()
                    .FirstOrDefaultAsync(u => u.NormalizedEmail == normalizedEmail, cancellationToken)
                    .ConfigureAwait(false);
            }

            if (existing is null)
            {
                var user = new TrislabUser
                {
                    UserName = demoUser.UserName,
                    Email = demoUser.Email,
                    EmailConfirmed = true,
                    FirstName = demoUser.FirstName,
                    LastName = demoUser.LastName,
                    NormalizedEmail = demoUser.Email.ToUpperInvariant(),
                    NormalizedUserName = demoUser.UserName.ToUpperInvariant(),
                };
                user.PasswordHash = hasher.HashPassword(user, _sharedPassword);
                var created = await userManager.CreateAsync(user).ConfigureAwait(false);
                if (!created.Succeeded)
                {
                    if (_logger.IsEnabled(LogLevel.Warning))
                    {
                        _logger.LogWarning(
                            "[demo-seed] [{Tenant}] failed to create '{Email}': {Errors}",
                            tenant.Id, demoUser.Email,
                            string.Join("; ", created.Errors.Select(e => e.Description)));
                    }
                    continue;
                }
                existing = user;
            }
            else
            {
                await EnsureSharedPasswordAsync(userManager, hasher, existing).ConfigureAwait(false);
            }

            await EnsureMembershipAsync(context, existing.Id, tenant.Id, cancellationToken).ConfigureAwait(false);

            foreach (var role in demoUser.Roles)
            {
                if (!await userManager.IsInRoleAsync(existing, role).ConfigureAwait(false))
                {
                    var roleEntity = await roleManager.FindByNameAsync(role).ConfigureAwait(false);
                    if (roleEntity is null) continue;
                    await userManager.AddToRoleAsync(existing, role).ConfigureAwait(false);
                }
            }
        }

        // Tenant admin (admin@<tenant>.com) was created by IdentityDbInitializer with the framework default password.
        // Realign it to the shared password so the dev login panel's advertised credential is truthful.
        if (!string.IsNullOrWhiteSpace(tenant.AdminEmail))
        {
            var admin = await userManager.FindByEmailAsync(tenant.AdminEmail).ConfigureAwait(false);
            if (admin is not null)
            {
                await EnsureSharedPasswordAsync(userManager, hasher, admin).ConfigureAwait(false);
            }
        }
    }

    /// <summary>The demo user is an accepted member of the tenant, as if they had accepted an invitation.</summary>
    private static async Task EnsureMembershipAsync(
        IdentityDbContext context, string userId, string tenantId, CancellationToken cancellationToken)
    {
        bool member = await context.TenantMemberships.IgnoreQueryFilters()
            .AnyAsync(m => m.UserId == userId && m.TenantId == tenantId, cancellationToken)
            .ConfigureAwait(false);
        if (member)
        {
            return;
        }

        context.TenantMemberships.Add(TenantMembership.CreateAccepted(userId, tenantId));
        await context.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    private async Task EnsureSharedPasswordAsync(
        UserManager<TrislabUser> userManager,
        PasswordHasher<TrislabUser> hasher,
        TrislabUser user)
    {
        if (await userManager.CheckPasswordAsync(user, _sharedPassword).ConfigureAwait(false))
        {
            return;
        }
        user.PasswordHash = hasher.HashPassword(user, _sharedPassword);
        var result = await userManager.UpdateAsync(user).ConfigureAwait(false);
        if (!result.Succeeded && _logger.IsEnabled(LogLevel.Warning))
        {
            _logger.LogWarning(
                "[demo-seed] failed to reset password for '{Email}': {Errors}",
                user.Email,
                string.Join("; ", result.Errors.Select(e => e.Description)));
        }
    }

    // [module:Catalog:begin]
    // ─── Catalog ────────────────────────────────────────────────────────

    /// <summary>
    /// Idempotently seeds the Catalog demo dataset (4 brands / 11 categories /
    /// 10 products) into the demo tenant. Bails when any catalog row already
    /// exists for that tenant.
    /// </summary>
    private async Task SeedTenantCatalogAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var dbContext = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        bool alreadySeeded = await dbContext.Brands.AnyAsync(cancellationToken).ConfigureAwait(false)
            || await dbContext.Categories.AnyAsync(cancellationToken).ConfigureAwait(false)
            || await dbContext.Products.AnyAsync(cancellationToken).ConfigureAwait(false);
        if (alreadySeeded) return;

        var brands = CatalogSeedData.BuildBrands();
        dbContext.Brands.AddRange(brands);

        var (roots, children) = CatalogSeedData.BuildCategories();
        dbContext.Categories.AddRange(roots);
        dbContext.Categories.AddRange(children);

        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

        var brandsByName = brands.ToDictionary(b => b.Name, b => b);
        var categoriesByName = roots.Concat(children).ToDictionary(c => c.Name, c => c);
        var products = CatalogSeedData.BuildProducts(brandsByName, categoriesByName);
        dbContext.Products.AddRange(products);
        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

        if (_logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation(
                "[demo-seed] [{Tenant}] seeded {BrandCount} brands, {CategoryCount} categories, {ProductCount} products",
                tenant.Id, brands.Count, roots.Count + children.Count, products.Count);
        }
    }

    // [module:Catalog:end]
    // [module:Tickets:begin]
    // ─── Tickets ────────────────────────────────────────────────────────

    private async Task SeedTenantTicketsAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var dbContext = scope.ServiceProvider.GetRequiredService<TicketsDbContext>();
        if (await dbContext.Tickets.AnyAsync(cancellationToken).ConfigureAwait(false))
        {
            return;
        }

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<TrislabUser>>();
        var usersByEmail = await userManager.Users
            .ToDictionaryAsync(u => u.Email!, u => Guid.Parse(u.Id), cancellationToken)
            .ConfigureAwait(false);

        Guid? UserId(string email) =>
            usersByEmail.TryGetValue(email, out var id) ? id : null;

        IReadOnlyList<TicketScenario> scenarios;
        if (demo.Id == Trislab.Id) scenarios = TrislabTicketScenarios(UserId);
        else if (demo.Id == Example.Id) scenarios = ExampleTicketScenarios(UserId);
        else scenarios = [];

        int number = 1;
        foreach (var scenario in scenarios)
        {
            if (scenario.ReporterUserId is null) continue;

            var ticket = Ticket.Create(
                number: $"TK-{number.ToString(CultureInfo.InvariantCulture)}",
                title: scenario.Title,
                description: scenario.Description,
                priority: scenario.Priority,
                reporterUserId: scenario.ReporterUserId.Value,
                assignedToUserId: scenario.AssignedToUserId);

            foreach (var (authorUserId, body) in scenario.Comments)
            {
                if (authorUserId is null) continue;
                ticket.AddComment(authorUserId.Value, body);
            }

            if (scenario.Resolve)
            {
                ticket.Resolve(scenario.ResolutionNote);
            }

            dbContext.Tickets.Add(ticket);
            number++;
        }

        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        if (_logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation(
                "[demo-seed] [{Tenant}] seeded {Count} demo ticket(s)",
                tenant.Id, number - 1);
        }
    }

    // [module:Tickets:end]
    // [module:Chat:begin]
    // ─── Chat ───────────────────────────────────────────────────────────

    private async Task SeedTenantChatAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var dbContext = scope.ServiceProvider.GetRequiredService<ChatDbContext>();
        if (await dbContext.Channels.AnyAsync(cancellationToken).ConfigureAwait(false))
        {
            return;
        }

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<TrislabUser>>();
        var usersByEmail = await userManager.Users
            .ToDictionaryAsync(u => u.Email!, u => u.Id, cancellationToken)
            .ConfigureAwait(false);

        string? UserId(string email) =>
            usersByEmail.TryGetValue(email, out var id) ? id : null;

        int channelCount = 0;
        int messageCount = 0;

        if (demo.Id == Trislab.Id)
        {
            var general = await SeedChannelAsync(
                dbContext,
                creator: UserId("admin@trislab.com"),
                name: "general",
                description: "Company-wide announcements and watercooler chatter.",
                isPrivate: false,
                additionalMembers: usersByEmail.Values
                    .Where(id => id != UserId("admin@trislab.com"))
                    .ToList(),
                messages:
                [
                    (UserId("admin@trislab.com"), "Welcome to Trislab! 👋 This channel is for company-wide announcements."),
                    (UserId("manager@trislab.com"), "Glad to have everyone here. Standups Mondays 10am sharp."),
                    (UserId("user@trislab.com"), "👋"),
                    (UserId("developer@trislab.com"), "Coffee chat in 10?"),
                ],
                cancellationToken);
            if (general is not null) { channelCount++; messageCount += 4; }

            var engineering = await SeedChannelAsync(
                dbContext,
                creator: UserId("manager@trislab.com"),
                name: "engineering",
                description: "Eng-only. Tickets, deploys, post-mortems.",
                isPrivate: true,
                additionalMembers: [UserId("user@trislab.com"), UserId("developer@trislab.com"), UserId("designer@trislab.com")],
                messages:
                [
                    (UserId("manager@trislab.com"), "What's everyone shipping this week?"),
                    (UserId("user@trislab.com"), "Login redesign — code review out tomorrow."),
                    (UserId("developer@trislab.com"), "Mobile hydration fix, then a perf pass on /reports."),
                ],
                cancellationToken);
            if (engineering is not null) { channelCount++; messageCount += 3; }

            var random = await SeedChannelAsync(
                dbContext,
                creator: UserId("admin@trislab.com"),
                name: "random",
                description: "Off-topic. Memes, weekend plans, dog photos.",
                isPrivate: false,
                additionalMembers: usersByEmail.Values
                    .Where(id => id != UserId("admin@trislab.com"))
                    .ToList(),
                messages:
                [
                    (UserId("finance@trislab.com"), "Anyone tried the new ramen place on 5th?"),
                    (UserId("hr@trislab.com"), "Two thumbs up. The tonkotsu is worth the wait."),
                ],
                cancellationToken);
            if (random is not null) { channelCount++; messageCount += 2; }

            // DM between alice + bob
            var aliceId = UserId("user@trislab.com");
            var bobId = UserId("developer@trislab.com");
            if (aliceId is not null && bobId is not null)
            {
                var dm = ChatChannel.CreateDirect(aliceId, bobId);
                dbContext.Channels.Add(dm);
                await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

                dbContext.Messages.Add(Message.Create(dm.Id, aliceId, "hey, got a sec for the hydration thing?"));
                dbContext.Messages.Add(Message.Create(dm.Id, bobId,   "yeah, throw me a repro and i'll look in the morning"));
                await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

                channelCount++; messageCount += 2;
            }
        }
        else if (demo.Id == Example.Id)
        {
            var general = await SeedChannelAsync(
                dbContext,
                creator: UserId("admin@example.com"),
                name: "general",
                description: "Company-wide channel.",
                isPrivate: false,
                additionalMembers: [UserId("user@example.com")],
                messages:
                [
                    (UserId("admin@example.com"), "Welcome to Example. Ping me here if you need anything."),
                ],
                cancellationToken);
            if (general is not null) { channelCount++; messageCount += 1; }
        }

        if (_logger.IsEnabled(LogLevel.Information) && channelCount > 0)
        {
            _logger.LogInformation(
                "[demo-seed] [{Tenant}] seeded {Channels} chat channel(s) and {Messages} message(s)",
                tenant.Id, channelCount, messageCount);
        }
    }

    private static async Task<ChatChannel?> SeedChannelAsync(
        ChatDbContext dbContext,
        string? creator,
        string name,
        string description,
        bool isPrivate,
        IReadOnlyList<string?> additionalMembers,
        IReadOnlyList<(string? AuthorUserId, string Body)> messages,
        CancellationToken cancellationToken)
    {
        if (creator is null) return null;

        var channel = ChatChannel.CreateChannel(name, description, isPrivate, creator);
        foreach (var memberId in additionalMembers.Where(m => m is not null && m != creator).Distinct())
        {
            try
            {
                channel.AddMember(memberId!, addedByUserId: creator);
            }
            catch (InvalidOperationException)
            {
                // "User already a member" — defensive against duplicate ids in the list.
            }
        }
        dbContext.Channels.Add(channel);
        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

        foreach (var (authorUserId, body) in messages)
        {
            if (authorUserId is null) continue;
            dbContext.Messages.Add(Message.Create(channel.Id, authorUserId, body));
        }
        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

        return channel;
    }

    // [module:Chat:end]
    // [module:Parties:begin]
    // ─── Parties ───────────────────────────────────────────────────

    /// <summary>
    /// Idempotently seeds the framework's made-up demo parties (two organizations, three people) into the demo
    /// tenant; <see cref="PartiesDemoData.SeedAsync"/> does nothing when the tenant already has a party.
    /// </summary>
    private async Task SeedTenantPartiesAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var dbContext = scope.ServiceProvider.GetRequiredService<PartiesDbContext>();
        int added = await PartiesDemoData.SeedAsync(dbContext, cancellationToken).ConfigureAwait(false);

        if (added > 0 && _logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation("[demo-seed] [{Tenant}] seeded {PartyCount} parties", tenant.Id, added);
        }
    }

    // [module:Parties:end]
    // [module:InvoiceDocuments:begin]
    // ─── InvoiceDocuments ──────────────────────────────────────────

    /// <summary>
    /// Idempotently seeds the demo tenant's invoice documents (an issuer profile, two customers on the demo parties,
    /// three items, and a pro forma, invoices and a credit note), made through the module's own commands inside the
    /// tenant's scope, so each tenant sees only its own. <see cref="InvoiceDocumentsDemoData.SeedAsync"/> does nothing
    /// when the tenant already has an issuer profile. It runs after the parties, because a customer is a profile on one.
    /// </summary>
    private async Task SeedTenantInvoiceDocumentsAsync(DemoTenant demo, CancellationToken cancellationToken)
    {
        using var scope = _services.CreateScope();
        var tenantStore = scope.ServiceProvider.GetRequiredService<IMultiTenantStore<AppTenantInfo, string>>();
        var tenant = await tenantStore.GetAsync(demo.Id, cancellationToken).ConfigureAwait(false);
        if (tenant is null) return;

        using var tenantUse = scope.ServiceProvider.GetRequiredService<ITenantAccessor>().Use(tenant);

        var mediator = scope.ServiceProvider.GetRequiredService<Mediator.IMediator>();
        bool added = await InvoiceDocumentsDemoData.SeedAsync(mediator, demo.Name, cancellationToken).ConfigureAwait(false);

        if (added && _logger.IsEnabled(LogLevel.Information))
        {
            _logger.LogInformation("[demo-seed] [{Tenant}] seeded the invoice documents", tenant.Id);
        }
    }

    // [module:InvoiceDocuments:end]
    // ─── Demo content shapes ───────────────────────────────────────────

    internal sealed record DemoTenant(string Id, string Name, string AdminEmail, string Issuer, string PlanKey);
    internal sealed record DemoUser(
        string UserName,
        string Email,
        string FirstName,
        string LastName,
        IReadOnlyList<string> Roles);
    internal sealed record DemoRole(string Name, string Description, IReadOnlyList<string> Permissions);
    // [module:Tickets:begin]
    private sealed record TicketScenario(
        string Title,
        string? Description,
        TicketPriority Priority,
        Guid? ReporterUserId,
        Guid? AssignedToUserId,
        IReadOnlyList<(Guid? AuthorUserId, string Body)> Comments,
        bool Resolve,
        string? ResolutionNote);

    // [module:Tickets:end]
    // The root tenant has one user, its administrator (MultitenancyConstants.Root.EmailAddress), whom the
    // framework seeds; the demo seed only realigns that administrator's password.
    private static IReadOnlyList<DemoUser> BuildRootUsers() => [];

    // Each demo user is named for their role or function; the tenant admin (admin@<tenant>) is seeded by the framework.
    private static IReadOnlyList<DemoUser> BuildTrislabUsers() =>
    [
        new("trislab.manager",   "manager@trislab.com",   "Manager",   "Trislab", ["Manager"]),
        new("trislab.support",   "support@trislab.com",   "Support",   "Trislab", ["Support"]),
        new("trislab.user",      "user@trislab.com",      "User",      "Trislab", [RoleConstants.Basic]),
        new("trislab.developer", "developer@trislab.com", "Developer", "Trislab", [RoleConstants.Basic]),
        new("trislab.designer",  "designer@trislab.com",  "Designer",  "Trislab", [RoleConstants.Basic]),
        new("trislab.tester",    "tester@trislab.com",    "Tester",    "Trislab", [RoleConstants.Basic]),
        new("trislab.sales",     "sales@trislab.com",     "Sales",     "Trislab", [RoleConstants.Basic]),
        new("trislab.marketing", "marketing@trislab.com", "Marketing", "Trislab", [RoleConstants.Basic]),
        new("trislab.finance",   "finance@trislab.com",   "Finance",   "Trislab", [RoleConstants.Basic]),
        new("trislab.hr",        "hr@trislab.com",        "HR",        "Trislab", [RoleConstants.Basic]),
    ];

    private static IReadOnlyList<DemoUser> BuildExampleUsers() =>
    [
        new("example.user",      "user@example.com",      "User",      "Example", [RoleConstants.Basic]),
    ];

    // Permission claims reference the module contracts constants — never raw strings.
    // A hand-typed name that doesn't match a registry entry (e.g. the old
    // "Permissions.Brands.View" vs the real "Permissions.Catalog.Brands.View")
    // is a claim that grants nothing, silently.
    private static IReadOnlyList<DemoRole> BuildTrislabCustomRoles() =>
    [
        new(
            "Manager",
            "Operations manager — full catalog + tickets + read-only users.",
            [
                IdentityPermissions.Users.View,
                IdentityPermissions.Users.Update,
                IdentityPermissions.UserRoles.View,
                IdentityPermissions.Roles.View,
                IdentityPermissions.Sessions.View,
                IdentityPermissions.Sessions.Revoke,
                IdentityPermissions.Groups.View,
                CatalogPermissions.Brands.View, // [module:Catalog]
                CatalogPermissions.Brands.Create, // [module:Catalog]
                CatalogPermissions.Brands.Update, // [module:Catalog]
                CatalogPermissions.Brands.Delete, // [module:Catalog]
                CatalogPermissions.Categories.View, // [module:Catalog]
                CatalogPermissions.Categories.Create, // [module:Catalog]
                CatalogPermissions.Categories.Update, // [module:Catalog]
                CatalogPermissions.Categories.Delete, // [module:Catalog]
                CatalogPermissions.Products.View, // [module:Catalog]
                CatalogPermissions.Products.Create, // [module:Catalog]
                CatalogPermissions.Products.Update, // [module:Catalog]
                CatalogPermissions.Products.Delete, // [module:Catalog]
                TicketsPermissions.Tickets.View, // [module:Tickets]
                TicketsPermissions.Tickets.Create, // [module:Tickets]
                TicketsPermissions.Tickets.Update, // [module:Tickets]
                TicketsPermissions.Tickets.Delete, // [module:Tickets]
                PartiesPermissions.Parties.View, // [module:Parties]
                PartiesPermissions.Parties.Create, // [module:Parties]
                PartiesPermissions.Parties.Update, // [module:Parties]
                PartiesPermissions.Parties.Delete, // [module:Parties]
                PartiesPermissions.Parties.Contact, // [module:Parties]
                InvoiceDocumentsPermissions.Customers.View, // [module:InvoiceDocuments]
                InvoiceDocumentsPermissions.Items.View, // [module:InvoiceDocuments]
                InvoiceDocumentsPermissions.Documents.View, // [module:InvoiceDocuments]
            ]),

        new(
            "Support",
            "Support agent — full tickets + read-only users.",
            [
                IdentityPermissions.Users.View,
                IdentityPermissions.UserRoles.View,
                IdentityPermissions.Sessions.View,
                IdentityPermissions.Sessions.Revoke,
                TicketsPermissions.Tickets.View, // [module:Tickets]
                TicketsPermissions.Tickets.Create, // [module:Tickets]
                TicketsPermissions.Tickets.Update, // [module:Tickets]
            ]),
    ];

    // [module:Tickets:begin]
    private static IReadOnlyList<TicketScenario> TrislabTicketScenarios(Func<string, Guid?> uid) =>
    [
        new("Login button broken on mobile",
            "Tapping login on iOS Safari does nothing on first tap. Have to double-tap.",
            TicketPriority.High,
            uid("user@trislab.com"),
            uid("support@trislab.com"),
            [
                (uid("support@trislab.com"),
                 "Confirmed on iPhone 15 Safari. Looks like a hydration race on the auth button. Looking now."),
            ],
            Resolve: false,
            ResolutionNote: null),

        new("Add dark mode to the dashboard",
            "Several customers have asked. Let's match the system preference by default.",
            TicketPriority.Medium,
            uid("developer@trislab.com"),
            uid("manager@trislab.com"),
            [],
            Resolve: false,
            ResolutionNote: null),

        new("Slow page load on /reports",
            "Initial render takes 6-8s with the full quarter view. Need to chunk the query or add a loader.",
            TicketPriority.High,
            uid("designer@trislab.com"),
            uid("manager@trislab.com"),
            [
                (uid("manager@trislab.com"), "Profiling now — the join against audits is the culprit."),
                (uid("designer@trislab.com"),   "Thanks. Let me know if you need a repro account."),
            ],
            Resolve: false,
            ResolutionNote: null),

        new("Update copyright year in footer",
            "Footer still says © 2024. Tiny fix, just flagging.",
            TicketPriority.Low,
            uid("tester@trislab.com"),
            uid("support@trislab.com"),
            [],
            Resolve: true,
            ResolutionNote: "Bumped to 2026 and added a year() helper so we don't have to chase it again."),

        new("Email notifications missing tenant logo",
            "Notification emails render the default placeholder instead of the tenant brand mark.",
            TicketPriority.Medium,
            uid("sales@trislab.com"),
            uid("manager@trislab.com"),
            [
                (uid("manager@trislab.com"),
                 "Template was hardcoded to /assets/default.png — switched to tenant.theme.logoUrl."),
            ],
            Resolve: true,
            ResolutionNote: "Released in 1.4.2. Verified across trislab and example."),

        new("Onboarding survey wording feels stiff",
            "Step 3 copy is robotic. Could we soften it?",
            TicketPriority.Low,
            uid("marketing@trislab.com"),
            null,
            [],
            Resolve: false,
            ResolutionNote: null),
    ];

    private static IReadOnlyList<TicketScenario> ExampleTicketScenarios(Func<string, Guid?> uid) =>
    [
        new("Need help wiring our Salesforce integration",
            "We're trying to set up the inbound webhook but it keeps returning 401. Maybe a tenant header thing?",
            TicketPriority.Medium,
            uid("user@example.com"),
            null,
            [],
            Resolve: false,
            ResolutionNote: null),

        new("Export to CSV truncates long descriptions",
            "Product descriptions over ~500 chars get cut off in the CSV download.",
            TicketPriority.Low,
            uid("user@example.com"),
            null,
            [],
            Resolve: false,
            ResolutionNote: null),
    ];
    // [module:Tickets:end]
}
