namespace App.Web;

/// <summary>
/// The web app's one place that knows the platform's setting names, as <c>App.Api/Platform/PlatformConfiguration.cs</c>
/// is the API's (docs/configuration.md). It turns them into the options the BFF, the cache and <c>/storage</c> read.
/// </summary>
internal static class WebPlatformSettings
{
    /// <summary>
    /// Adds the options mapped from the platform's settings. Configuration added after it, such as a test host's, still
    /// wins. The API's address is <c>API_UPSTREAM</c> when set (the AppHost, docker-compose.yml), else the stamp's api
    /// app, <c>http://ca-{PLATFORM_STAMP}-api</c>; the storage's is <c>STORAGE_UPSTREAM</c>, else the stamp's
    /// <c>http://ca-{PLATFORM_STAMP}-storage:9000</c>. Without either, <c>Bff:ApiBaseAddress</c> stays as configured,
    /// and the BFF's validation stops the app when it is empty.
    /// </summary>
    public static void AddWebPlatformSettings(this IConfigurationManager configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        var settings = new Dictionary<string, string?>(StringComparer.Ordinal)
        {
            ["Platform:Environment"] = Value(configuration, "PLATFORM_ENVIRONMENT") ?? "local",
        };

        if (Upstream(configuration, "API_UPSTREAM", "api") is { } api)
        {
            settings["Bff:ApiBaseAddress"] = api;
        }

        if (Upstream(configuration, "STORAGE_UPSTREAM", "storage:9000") is { } storage)
        {
            settings["WebApp:StorageUpstream"] = storage;
        }

        if (Value(configuration, "REDIS_URL") is { } redis)
        {
            settings["CachingOptions:Redis"] = redis;
        }

        configuration.AddInMemoryCollection(settings);
    }

    /// <summary>
    /// An upstream from its setting, or the stamp's app (<c>http://ca-{PLATFORM_STAMP}-{app}</c>), or null when neither
    /// is set. Only a scheme, a host and a port: the path stays the request's own.
    /// </summary>
    internal static string? Upstream(IConfiguration configuration, string setting, string stampApp)
    {
        if (Value(configuration, setting) is { } upstream)
        {
            if (!Uri.TryCreate(upstream, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
                || uri.AbsolutePath != "/" || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.UserInfo))
            {
                throw new InvalidOperationException($"{setting} '{upstream}' isn't http(s)://<host>[:<port>].");
            }

            return uri.GetLeftPart(UriPartial.Authority) + "/";
        }

        // Inside the stamp's private network, where the apps talk plain http to each other.
#pragma warning disable S5332
        return Value(configuration, "PLATFORM_STAMP") is { } stamp ? $"http://ca-{stamp}-{stampApp}/" : null;
#pragma warning restore S5332
    }

    private static string? Value(IConfiguration configuration, string name) =>
        configuration[name] is { Length: > 0 } value ? value : null;
}
