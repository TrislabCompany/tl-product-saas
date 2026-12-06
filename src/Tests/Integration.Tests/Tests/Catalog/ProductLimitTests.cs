using System.Text.Json;
using System.Text.Json.Serialization;
using Trislab.Modules.SubscriptionsUsage.Contracts;
using Trislab.Modules.SubscriptionsUsage.Contracts.Dtos;
using Integration.Tests.Infrastructure;
using Integration.Tests.Infrastructure.Extensions;

namespace Integration.Tests.Tests.Catalog;

/// <summary>
/// The Catalog sample's usage meter, <c>catalog-products</c> (a gauge with a hard limit, default 100): a plan's limit
/// stops creating and restoring products with a 409 <c>Billing.LimitReached</c>, and the tenant sees its usage at
/// <c>GET /billing/limits/me</c>. Every test uses a fresh tenant, because root is never limited.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class ProductLimitTests
{
    private const string BillingBasePath = "/api/v1/billing";
    private const string MeterKey = "catalog-products";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() }
    };

    private readonly AuthHelper _auth;

    public ProductLimitTests(TrislabWebApplicationFactory factory)
    {
        _auth = new AuthHelper(factory);
    }

    [Fact]
    public async Task Meters_Should_ListTheCatalogMeter_ForRoot()
    {
        using var root = await _auth.CreateRootAdminClientAsync();

        using var response = await root.GetAsync($"{BillingBasePath}/meters");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var meters = await ParseAsync<List<UsageMeterDto>>(response);
        meters.ShouldContain(m =>
            m.Key == MeterKey && m.Mode == UsageLimitMode.HardLimit && m.IsGauge && m.DefaultLimit == 100);
    }

    [Fact]
    public async Task CreateProduct_Should_Return409LimitReached_PastThePlansLimit_AndShowTheUsage()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var planKey = UniqueKey("catalog-limit");
        await CreatePlanWithLimitAsync(root, planKey, limit: 2);
        var (tenant, tenantId) = await CreateTenantClientAsync(root, "create");
        using var _tenant = tenant;
        await AssignSubscriptionAsync(root, tenantId, planKey);
        var (brandId, categoryId) = await CreateBrandAndCategoryAsync(tenant);

        using var first = await CreateProductAsync(tenant, brandId, categoryId);
        using var second = await CreateProductAsync(tenant, brandId, categoryId);
        using var refused = await CreateProductAsync(tenant, brandId, categoryId);

        first.StatusCode.ShouldBe(HttpStatusCode.OK);
        second.StatusCode.ShouldBe(HttpStatusCode.OK);
        refused.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var body = await refused.Content.ReadAsStringAsync();
        body.ShouldContain("\"code\":\"Billing.LimitReached\"", customMessage: body);

        var usage = await GetMyUsageAsync(tenant);
        usage.Used.ShouldBe(2, "the refused product is not counted");
        usage.Limit.ShouldBe(2);
        usage.Mode.ShouldBe(UsageLimitMode.HardLimit);
    }

    [Fact]
    public async Task DeletingAProduct_Should_FreeAUnit_AndRestoringPastTheLimit_Should_Return409()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var planKey = UniqueKey("catalog-restore");
        await CreatePlanWithLimitAsync(root, planKey, limit: 1);
        var (tenant, tenantId) = await CreateTenantClientAsync(root, "restore");
        using var _tenant = tenant;
        await AssignSubscriptionAsync(root, tenantId, planKey);
        var (brandId, categoryId) = await CreateBrandAndCategoryAsync(tenant);

        using var first = await CreateProductAsync(tenant, brandId, categoryId);
        first.StatusCode.ShouldBe(HttpStatusCode.OK);
        var firstId = await first.DeserializeAsync<Guid>();
        using var deleted = await tenant.DeleteAsync($"{TestConstants.CatalogBasePath}/products/{firstId}");
        deleted.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await GetMyUsageAsync(tenant)).Used.ShouldBe(0, "a deleted product frees its unit");

        using var second = await CreateProductAsync(tenant, brandId, categoryId);
        second.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var restore = await tenant.PostAsync(
            $"{TestConstants.CatalogBasePath}/products/{firstId}/restore", content: null);

        restore.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        var body = await restore.Content.ReadAsStringAsync();
        body.ShouldContain("\"code\":\"Billing.LimitReached\"", customMessage: body);
        (await GetMyUsageAsync(tenant)).Used.ShouldBe(1);
    }

    [Fact]
    public async Task TenantWithoutAPlanLimit_Should_UseTheMetersDefault()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var (tenant, _) = await CreateTenantClientAsync(root, "default");
        using var _tenant = tenant;

        var usage = await GetMyUsageAsync(tenant);

        usage.Used.ShouldBe(0);
        usage.Limit.ShouldBe(100);
        usage.Allowed.ShouldBeTrue();
    }

    // Root is not tested here: the framework never limits the root tenant whatever plan it is on, so no limit could be hit.

    [Fact]
    public async Task ATenantsFullLimit_Should_NotAffectAnotherTenantOnALimitedPlan()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var planKey = UniqueKey("catalog-iso");
        await CreatePlanWithLimitAsync(root, planKey, limit: 1);
        var (tenantA, tenantAId) = await CreateTenantClientAsync(root, "isoa");
        using var _a = tenantA;
        var (tenantB, tenantBId) = await CreateTenantClientAsync(root, "isob");
        using var _b = tenantB;
        await AssignSubscriptionAsync(root, tenantAId, planKey);
        await AssignSubscriptionAsync(root, tenantBId, planKey);
        var (brandA, categoryA) = await CreateBrandAndCategoryAsync(tenantA);
        var (brandB, categoryB) = await CreateBrandAndCategoryAsync(tenantB);

        using var fillA = await CreateProductAsync(tenantA, brandA, categoryA);
        using var refusedA = await CreateProductAsync(tenantA, brandA, categoryA);
        using var firstB = await CreateProductAsync(tenantB, brandB, categoryB);

        fillA.StatusCode.ShouldBe(HttpStatusCode.OK);
        refusedA.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        firstB.StatusCode.ShouldBe(HttpStatusCode.OK, "tenant B has its own count");
        var usageB = await GetMyUsageAsync(tenantB);
        usageB.Used.ShouldBe(1);
        usageB.Limit.ShouldBe(1);
    }

    [Fact]
    public async Task RestoringAProductThatIsNotDeleted_Should_ReturnOk_WithoutALimitCheck()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var planKey = UniqueKey("catalog-live");
        await CreatePlanWithLimitAsync(root, planKey, limit: 1);
        var (tenant, tenantId) = await CreateTenantClientAsync(root, "live");
        using var _tenant = tenant;
        await AssignSubscriptionAsync(root, tenantId, planKey);
        var (brandId, categoryId) = await CreateBrandAndCategoryAsync(tenant);
        using var created = await CreateProductAsync(tenant, brandId, categoryId);
        var productId = await created.DeserializeAsync<Guid>();

        using var restore = await tenant.PostAsync(
            $"{TestConstants.CatalogBasePath}/products/{productId}/restore", content: null);

        restore.StatusCode.ShouldBe(HttpStatusCode.OK, "the tenant is at its limit, but nothing comes back from the trash");
        (await GetMyUsageAsync(tenant)).Used.ShouldBe(1);
    }

    private static async Task<UsageLimitStatusDto> GetMyUsageAsync(HttpClient client)
    {
        using var response = await client.GetAsync($"{BillingBasePath}/limits/me");
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        var all = JsonSerializer.Deserialize<List<UsageLimitStatusDto>>(json, JsonOptions)
            ?? throw new InvalidOperationException($"Failed to deserialize the usage. Body: {json}");
        return all.Single(u => u.MeterKey == MeterKey);
    }

    private static async Task<T> ParseAsync<T>(HttpResponseMessage response)
    {
        var json = await response.Content.ReadAsStringAsync();
        return JsonSerializer.Deserialize<T>(json, JsonOptions)
            ?? throw new InvalidOperationException($"Failed to deserialize the response. Body: {json}");
    }

    private static string UniqueKey(string prefix) => $"{prefix}-{Guid.NewGuid().ToString("N")[..8]}";

    private static async Task CreatePlanWithLimitAsync(HttpClient root, string key, long limit)
    {
        using var created = await root.PostAsJsonAsync($"{BillingBasePath}/plans",
            new { key, name = $"Plan {key}", currency = "EUR", monthlyBasePrice = 0m });
        var createdBody = await created.Content.ReadAsStringAsync();
        created.StatusCode.ShouldBe(HttpStatusCode.OK, $"CreatePlan failed: {createdBody}");
        var planId = await created.DeserializeAsync<Guid>();

        using var set = await root.PutAsJsonAsync($"{BillingBasePath}/plans/{planId}/limits",
            new { limits = new[] { new { meterKey = MeterKey, limit, extraUnitPrice = (decimal?)null } } });
        var setBody = await set.Content.ReadAsStringAsync();
        set.StatusCode.ShouldBe(HttpStatusCode.OK, $"SetPlanLimits failed: {setBody}");
    }

    private static async Task AssignSubscriptionAsync(HttpClient root, string tenantId, string planKey)
    {
        using var response = await root.PostAsJsonAsync($"{BillingBasePath}/subscriptions", new { tenantId, planKey });
        var body = await response.Content.ReadAsStringAsync();
        response.StatusCode.ShouldBe(HttpStatusCode.OK, $"AssignSubscription failed: {body}");
    }

    /// <summary>A brand and a category for the client's tenant; products need both.</summary>
    private static async Task<(Guid BrandId, Guid CategoryId)> CreateBrandAndCategoryAsync(HttpClient client)
    {
        using var brand = await client.PostAsJsonAsync(
            $"{TestConstants.CatalogBasePath}/brands",
            new { name = $"Brand-{Guid.NewGuid():N}"[..14], description = (string?)null, logoUrl = (string?)null });
        brand.StatusCode.ShouldBe(HttpStatusCode.OK, $"setup failed to create brand: {await brand.Content.ReadAsStringAsync()}");

        using var category = await client.PostAsJsonAsync(
            $"{TestConstants.CatalogBasePath}/categories",
            new { name = $"Cat-{Guid.NewGuid():N}"[..12], description = (string?)null, parentCategoryId = (Guid?)null });
        category.StatusCode.ShouldBe(HttpStatusCode.OK, $"setup failed to create category: {await category.Content.ReadAsStringAsync()}");

        return (await brand.DeserializeAsync<Guid>(), await category.DeserializeAsync<Guid>());
    }

    private static Task<HttpResponseMessage> CreateProductAsync(HttpClient client, Guid brandId, Guid categoryId)
    {
        var unique = Guid.NewGuid().ToString("N")[..8];
        return client.PostAsJsonAsync(
            $"{TestConstants.CatalogBasePath}/products",
            new
            {
                sku = $"LIM-{unique.ToUpperInvariant()}",
                name = $"Limit product {unique}",
                description = (string?)null,
                brandId,
                categoryId,
                priceAmount = 1m,
                priceCurrency = "USD",
                stock = 1,
            });
    }

    /// <summary>Provisions a fresh tenant and returns an authenticated admin client for it.</summary>
    private async Task<(HttpClient Client, string TenantId)> CreateTenantClientAsync(HttpClient root, string label)
    {
        var uniqueId = Guid.NewGuid().ToString("N")[..8];
        var tenantId = $"plimit-{label}-{uniqueId}";
        var adminEmail = $"plimit-{label}-{uniqueId}@tenant.com";

        using var created = await root.PostAsJsonAsync(TestConstants.TenantsBasePath, new
        {
            id = tenantId,
            name = $"Tenant {tenantId}",
            connectionString = (string?)null,
            adminEmail,
            adminPassword = TestConstants.DefaultPassword,
            issuer = $"{tenantId}.issuer"
        });
        var body = await created.Content.ReadAsStringAsync();
        created.StatusCode.ShouldBe(HttpStatusCode.Created, $"Create tenant failed: {body}");
        await TenantProvisioningWait.WaitForProvisioningAsync(root, tenantId);

        for (var attempt = 0; attempt < 29; attempt++)
        {
            try
            {
                return (await _auth.CreateAuthenticatedClientAsync(adminEmail, TestConstants.DefaultPassword, tenantId), tenantId);
            }
            catch (HttpRequestException)
            {
                await Task.Delay(1000);
            }
        }

        return (await _auth.CreateAuthenticatedClientAsync(adminEmail, TestConstants.DefaultPassword, tenantId), tenantId);
    }
}
