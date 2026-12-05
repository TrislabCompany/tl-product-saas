extern alias web;

using Integration.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Trislab.Framework.Bff;

namespace Integration.Tests.Tests.Web;

/// <summary>The web app of a front end (src/Host/App.Web), as the browser meets it, for the tests of both apps.</summary>
internal static class WebApps
{
    public const string CookieName = "__Host-bff";

    public static HttpClient Browser(WebAppFactory web, bool handleCookies = true) => web.CreateClient(new WebApplicationFactoryClientOptions
    {
        // The session cookie is Secure: the browser sends it over https only.
        BaseAddress = new Uri("https://localhost"),
        HandleCookies = handleCookies,
        AllowAutoRedirect = false,
    });

    public static string SessionCookie(HttpResponseMessage response) =>
        response.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith(CookieName + "=", StringComparison.Ordinal));

    /// <summary>A sign-in as the page sends it: with X-CSRF, and with the app header only when a test forges one.</summary>
    public static Task<HttpResponseMessage> SignInAsync(HttpClient browser, string email, string? tenant, string? app, CancellationToken ct)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, new Uri("/api/v1/identity/token/issue", UriKind.Relative))
        {
            Content = JsonContent.Create(new { email, password = TestConstants.DefaultPassword }),
        };
        request.Headers.Add(BffDefaults.CsrfHeader, "1");
        if (tenant is not null)
        {
            request.Headers.Add("tenant", tenant);
        }

        if (app is not null)
        {
            request.Headers.Add(BffDefaults.AppHeader, app);
        }

        return browser.SendAsync(request, ct);
    }

    /// <summary>A new tenant, provisioned, and its admin's e-mail: a dashboard account.</summary>
    public static async Task<(string Email, string Tenant)> ProvisionTenantAsync(
        TrislabWebApplicationFactory api, string prefix, CancellationToken ct)
    {
        var tenant = $"{prefix}-{Guid.NewGuid().ToString("N")[..8]}";
        var email = $"{tenant}-admin@tenant.com";
        using var root = await new AuthHelper(api).CreateRootAdminClientAsync(ct);
        using var created = await root.PostAsJsonAsync(TestConstants.TenantsBasePath, new
        {
            id = tenant,
            name = $"Tenant {tenant}",
            connectionString = (string?)null,
            adminEmail = email,
            adminPassword = TestConstants.DefaultPassword,
            issuer = $"{tenant}.issuer",
        }, ct);
        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync(ct));
        await TenantProvisioningWait.WaitForProvisioningAsync(root, tenant);
        return (email, tenant);
    }
}

/// <summary>The web app with its BFF calling the test API in memory, a single sign-on provider and test files.</summary>
internal sealed class WebAppFactory(
    TrislabWebApplicationFactory api, string webRoot, string? app, IReadOnlyDictionary<string, string?>? settings = null)
    : WebApplicationFactory<web::Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.UseEnvironment("Production")
            .UseWebRoot(webRoot)
            .ConfigureAppConfiguration(configuration => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Bff:App"] = app,
                ["Bff:ApiBaseAddress"] = "http://localhost/",
                ["Bff:Sso:entra:Authority"] = "https://login.example.test/tenant/v2.0",
                ["Bff:Sso:entra:ClientId"] = "test-client",
                ["Bff:Sso:entra:ClientSecret"] = "test-client-secret",
                ["PUBLIC_DEFAULT_LANGUAGE"] = "sl-SI",
                ["JWT_SIGNING_KEY"] = "never-in-config-json",
            }).AddInMemoryCollection(settings ?? new Dictionary<string, string?>()))
            .ConfigureServices(services =>
                services.AddSingleton(new BffApiChannel(api.Server.CreateHandler(), new Uri("http://localhost/"))));
}
