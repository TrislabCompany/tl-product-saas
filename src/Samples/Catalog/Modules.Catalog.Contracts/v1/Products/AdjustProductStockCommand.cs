using Mediator;

namespace Trislab.Modules.Catalog.Contracts.v1.Products;

public sealed record AdjustProductStockCommand(
    Guid ProductId,
    int Delta) : ICommand<int>;

/// <summary>The product's stock after the adjustment.</summary>
public sealed record ProductStockDto(int Stock);
