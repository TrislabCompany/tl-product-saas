using Microsoft.EntityFrameworkCore;
using Trislab.Modules.Catalog.Data;
using Trislab.Modules.SubscriptionsUsage.Contracts;
using Trislab.Modules.SubscriptionsUsage.Contracts.Limits;

namespace Trislab.Modules.Catalog;

/// <summary>
/// The sample's usage meter: how many products a tenant has in its catalog right now. A gauge (it counts what
/// exists, so deleting a product frees a unit) with a hard limit: the plan decides how many, root sets it per plan,
/// and creating or restoring a product past it is a 409 <c>Billing.LimitReached</c>. Copy it to limit something of your own.
/// </summary>
public sealed class CatalogProductsMeter(CatalogDbContext dbContext) : IUsageGauge
{
    /// <summary>The key plans store their limit under. Never change it once a plan has a limit for it.</summary>
    public const string MeterKey = "catalog-products";

    public string Key => MeterKey;

    // The framework keeps meter names in English: they are shown as they are, in the admin app, the dashboard and the 409 message.
    public string Name => "Catalog products";

    public UsageLimitMode Mode => UsageLimitMode.HardLimit;

    /// <summary>What a plan with no limit of its own gives away. Generous, so a forgotten plan does not block a tenant.</summary>
    public long? DefaultLimit => 100;

    /// <summary>The tenant's live products: the query filters keep to the current tenant and leave out the trash.</summary>
    public async ValueTask<long> GetCurrentAsync(string tenantId, CancellationToken cancellationToken = default) =>
        await dbContext.Products.LongCountAsync(cancellationToken).ConfigureAwait(false);
}
