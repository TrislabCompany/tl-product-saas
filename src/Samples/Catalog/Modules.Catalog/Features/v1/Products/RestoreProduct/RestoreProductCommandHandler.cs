using Trislab.Framework.Core.Exceptions;
using Trislab.Framework.Persistence;
using Trislab.Modules.Catalog.Contracts.v1.Products;
using Trislab.Modules.Catalog.Data;
using Trislab.Modules.Catalog.Localization;
using Trislab.Modules.SubscriptionsUsage.Contracts.Limits;
using Mediator;
using Microsoft.EntityFrameworkCore;

namespace Trislab.Modules.Catalog.Features.v1.Products.RestoreProduct;

public sealed class RestoreProductCommandHandler(CatalogDbContext dbContext, IUsageLimits usageLimits)
    : ICommandHandler<RestoreProductCommand, Guid>
{
    public async ValueTask<Guid> Handle(RestoreProductCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var product = await dbContext.Products
            .IgnoreQueryFilters([QueryFilters.SoftDelete])
            .FirstOrDefaultAsync(p => p.Id == command.ProductId, cancellationToken)
            .ConfigureAwait(false)
            ?? throw new NotFoundException($"Product {command.ProductId} not found.")
                .Localized<CatalogResources>("Catalog.ProductNotFound", command.ProductId);

        // A gauge is checked before the save, so concurrent restores can overshoot a little; the framework accepts that (only counters are atomic).
        // A restored product counts again, so it must fit the plan's limit like a new one.
        if (product.IsDeleted)
        {
            await usageLimits.EnsureWithinLimitAsync(CatalogProductsMeter.MeterKey, 1, cancellationToken).ConfigureAwait(false);
        }

        product.Restore();
        await dbContext.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return product.Id;
    }
}
