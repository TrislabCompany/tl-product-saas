using Trislab.Framework.Web.Localization;
using Trislab.Modules.Catalog.Localization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Localization;

namespace Catalog.Tests.Support;

// Builds a REAL IStringLocalizer<CatalogResources> bound to the embedded JSON catalog
// so validators that require a localizer can be
// instantiated in unit tests exercising the actual catalog rather than a stub.
internal static class CatalogResourcesLocalizerFactory
{
    public static IStringLocalizer<CatalogResources> Create()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddTrislabTranslations();
        return services.BuildServiceProvider().GetRequiredService<IStringLocalizer<CatalogResources>>();
    }
}
