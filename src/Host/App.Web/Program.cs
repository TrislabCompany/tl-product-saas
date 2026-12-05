using App.Web;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.HttpOverrides;
using Trislab.Framework.Bff;
using Trislab.Framework.Caching;
using Trislab.Framework.Web.Observability.Logging.Serilog;

// The web app of one front end, the admin console or the dashboard: it serves the app's build and is its
// backend-for-frontend (BFF, D-46 of tl-product-ideas). The browser talks only to this app, on one origin: the files,
// /config.json, the BFF's /bff routes, /api, which the BFF forwards to the API with the session's token, and /storage,
// which goes to the stamp's object storage. The browser holds only the session cookie, never a token
// (docs/architecture.md, .claude/rules/security.md).
var builder = WebApplication.CreateBuilder(args);

// The platform's settings (PLATFORM_*, API_UPSTREAM, STORAGE_UPSTREAM, REDIS_URL) become the options below, and only here.
builder.Configuration.AddWebPlatformSettings();

// The log contract of the platform (D-48): JSON lines with the environment, stamp and trace id when PLATFORM_ENVIRONMENT is set,
// personal data redacted. The BFF's own line for a front-end error (/bff/client-errors) needs it.
builder.Services.AddHttpContextAccessor();
builder.AddTrislabLogging();

// The stamp's ingress ends TLS and sends the visitor's address and scheme in X-Forwarded-*. Only the private networks
// are trusted with them, as in the API: the BFF builds the single sign-on callback's https address from them.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.ForwardLimit = 1;
    options.KnownProxies.Clear();
    options.KnownIPNetworks.Clear();
    foreach (var network in WebApp.PrivateNetworks)
    {
        options.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(network));
    }
});

// The sessions and the key ring that encrypts them: Redis when the stamp has a cache (REDIS_URL), shared by every
// replica; without it they live in this replica's memory, so platform.yaml runs one replica (docs/deployment.md).
builder.Services.AddTrislabCaching(builder.Configuration);
builder.Services.AddTrislabBff(builder.Configuration);
builder.Services.AddWebApp(builder.Configuration);
builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseForwardedHeaders();
app.UseStaticSite();

// Liveness and readiness: the process answers. The files are in the image, and the API has its own probes.
app.MapHealthChecks("/healthz", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/readyz", new HealthCheckOptions { Predicate = _ => false });
app.MapConfigJson();
app.MapStorage();
app.MapTrislabBff();
app.MapSpaFallback();

WebApp.LogStarting(app.Logger, app.Configuration["Bff:App"], app.Configuration["Platform:Environment"]);

await app.RunAsync().ConfigureAwait(false);
