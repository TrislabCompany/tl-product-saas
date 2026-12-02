using Microsoft.Extensions.Options;
using Trislab.Framework.Bff;
using Yarp.ReverseProxy.Transforms;

namespace App.Web;

/// <summary>The web app's own settings (<c>WebApp</c>), next to the BFF's (<c>Bff</c>).</summary>
internal sealed class WebAppOptions
{
    /// <summary>
    /// The stamp's object storage, where <c>/storage</c> goes (from <c>STORAGE_UPSTREAM</c> or the stamp). Empty: the
    /// app has no <c>/storage</c>, and the path is a 404.
    /// </summary>
    public Uri? StorageUpstream { get; set; }
}

/// <summary>The web app's registration and its <c>/storage</c> route.</summary>
internal static partial class WebApp
{
    /// <summary>The networks trusted with X-Forwarded-*: the stamp's ingress, and this machine.</summary>
    internal static readonly string[] PrivateNetworks = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8"];

    /// <summary>The apps the API knows (<c>X-Trislab-App</c>); each front end's image sets its own <c>Bff:App</c>.</summary>
    internal static readonly string[] Apps = ["admin", "dashboard"];

    /// <summary>
    /// Binds <see cref="WebAppOptions"/> and checks at startup that <c>Bff:App</c> names one of the two apps: the API
    /// signs a root account in only to <c>admin</c> and a tenant's account only to <c>dashboard</c>, so a web app
    /// without its app would sign nobody in.
    /// </summary>
    public static IServiceCollection AddWebApp(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptions<WebAppOptions>().Bind(configuration.GetSection("WebApp")).ValidateOnStart();
        services.AddOptions<BffOptions>()
            .Validate(o => Apps.Contains(o.App, StringComparer.Ordinal), "Bff:App must be admin or dashboard (Bff__App in the image).")
            .ValidateOnStart();
        return services;
    }

    /// <summary>
    /// <c>/storage</c> goes to the stamp's object storage as nginx sent it: the whole path, and the visitor's own Host,
    /// which a presigned address is signed for (<c>S3_PUBLIC_ENDPOINT</c> is this app's origin). No size limit: a file
    /// goes up with its presigned address in one request. The storage checks the signature; the BFF adds nothing.
    /// </summary>
    public static WebApplication MapStorage(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);

        if (app.Services.GetRequiredService<IOptions<WebAppOptions>>().Value.StorageUpstream is not { } storage)
        {
            return app;
        }

        app.MapForwarder("/storage/{**rest}", storage.GetLeftPart(UriPartial.Authority), transforms =>
            {
                transforms.AddOriginalHost(useOriginal: true);
                transforms.AddRequestHeaderRemove("Cookie");
            })
            .WithMetadata(new Microsoft.AspNetCore.Mvc.DisableRequestSizeLimitAttribute())
            .ExcludeFromDescription();
        return app;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Starting the {App} app in the environment {Environment}")]
    internal static partial void LogStarting(ILogger logger, string? app, string? environment);
}
