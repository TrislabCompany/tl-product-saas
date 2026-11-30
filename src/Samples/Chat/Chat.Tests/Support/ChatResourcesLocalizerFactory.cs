using Trislab.Framework.Web.Localization;
using Trislab.Modules.Chat.Localization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Localization;

namespace Chat.Tests.Support;

// Builds a REAL IStringLocalizer<ChatResources> bound to the embedded JSON catalog
// so validators that require a localizer can be
// instantiated in unit tests exercising the actual catalog rather than a stub.
internal static class ChatResourcesLocalizerFactory
{
    public static IStringLocalizer<ChatResources> Create()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddTrislabTranslations();
        return services.BuildServiceProvider().GetRequiredService<IStringLocalizer<ChatResources>>();
    }
}
