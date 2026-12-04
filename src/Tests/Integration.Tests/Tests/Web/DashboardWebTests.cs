extern alias web;

using System.Text.Json;
using Integration.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using Trislab.Framework.Bff;

namespace Integration.Tests.Tests.Web;

/// <summary>
/// The dashboard's web app (src/Host/App.Web) in front of the API, as the browser meets it (D-46 of tl-product-ideas,
/// docs/architecture.md): it serves the dashboard with nginx's headers, and its BFF signs a tenant's user in through
/// the API as the dashboard, keeps the tokens and gives the browser only an httpOnly cookie.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class DashboardWebTests : IAsyncLifetime
{
    private const string CookieName = WebApps.CookieName;

    private readonly TrislabWebApplicationFactory _api;
    private readonly string _webRoot = Directory.CreateTempSubdirectory("dashboard-wwwroot-").FullName;
    private WebAppFactory _web = default!;

    public DashboardWebTests(TrislabWebApplicationFactory api)
    {
        _api = api;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await File.WriteAllTextAsync(Path.Combine(_webRoot, "index.html"), "<!doctype html><title>index</title>", Ct);
        Directory.CreateDirectory(Path.Combine(_webRoot, "assets"));
        await File.WriteAllTextAsync(Path.Combine(_webRoot, "assets", "app-0123.js"), "console.log(1);", Ct);
        _web = new WebAppFactory(_api, _webRoot, "dashboard");
    }

    public async ValueTask DisposeAsync()
    {
        await _web.DisposeAsync();
        Directory.Delete(_webRoot, recursive: true);
    }

    [Fact]
    public async Task Serves_the_app_on_every_route_with_the_security_headers()
    {
        using var browser = Browser();

        foreach (var path in new[] { "/", "/login", "/no/such/page" })
        {
            using var response = await browser.GetAsync(new Uri(path, UriKind.Relative), Ct);

            response.StatusCode.ShouldBe(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("<title>index</title>");
            response.Headers.CacheControl?.ToString().ShouldBe("no-cache");
            response.Headers.GetValues("X-Frame-Options").Single().ShouldBe("DENY");
            response.Headers.GetValues("X-Content-Type-Options").Single().ShouldBe("nosniff");
            var csp = response.Headers.GetValues("Content-Security-Policy").Single();
            csp.ShouldContain("default-src 'self'");
            csp.ShouldContain("frame-ancestors 'none'");
            csp.ShouldContain("font-src 'self' https://fonts.gstatic.com");
        }
    }

    [Fact]
    public async Task Keeps_hashed_assets_for_a_year_and_answers_404_for_a_missing_file_or_bff_route()
    {
        using var browser = Browser();

        using var asset = await browser.GetAsync(new Uri("/assets/app-0123.js", UriKind.Relative), Ct);
        asset.StatusCode.ShouldBe(HttpStatusCode.OK);
        asset.Headers.CacheControl?.ToString().ShouldBe("public, max-age=31536000, immutable");

        // Without a storage upstream there is no /storage either.
        foreach (var path in new[] { "/assets/app-gone.js", "/bff/no-such-route", "/storage/bucket/file" })
        {
            using var response = await browser.GetAsync(new Uri(path, UriKind.Relative), Ct);
            response.StatusCode.ShouldBe(HttpStatusCode.NotFound, path);
        }
    }

    [Fact]
    public async Task Config_json_holds_only_platform_and_public_settings_and_the_sso_providers()
    {
        using var browser = Browser();

        using var response = await browser.GetAsync(new Uri("/config.json", UriKind.Relative), Ct);

        response.Headers.CacheControl?.ToString().ShouldBe("no-store");
        var config = await response.Content.ReadFromJsonAsync<Dictionary<string, string>>(Ct);
        config.ShouldNotBeNull();
        config["PUBLIC_DEFAULT_LANGUAGE"].ShouldBe("sl-SI");
        config["PUBLIC_SSO_PROVIDERS"].ShouldBe("entra");
        config.Keys.ShouldAllBe(k => k.StartsWith("PLATFORM_", StringComparison.Ordinal) || k.StartsWith("PUBLIC_", StringComparison.Ordinal));
        config.Values.ShouldNotContain(v => v.Contains("test-client-secret", StringComparison.Ordinal));

        // A posted form that leads to the provider (linking it, an invitation) is allowed to go there.
        response.Headers.GetValues("Content-Security-Policy").Single()
            .ShouldContain("form-action 'self' https://login.example.test");
    }

    [Fact]
    public async Task Answers_the_health_probes()
    {
        using var browser = Browser();

        foreach (var path in new[] { "/healthz", "/readyz" })
        {
            using var response = await browser.GetAsync(new Uri(path, UriKind.Relative), Ct);
            response.StatusCode.ShouldBe(HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task Names_the_app_itself_so_a_product_admin_cannot_sign_in_to_the_dashboard()
    {
        using var browser = Browser();

        // The browser's word for the app is dropped: the BFF sends its own, dashboard, and the API keeps root out.
        using var signIn = await SignInAsync(browser, TestConstants.RootAdminEmail, TestConstants.RootTenantId, app: "admin");

        signIn.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        signIn.Headers.Contains("Set-Cookie").ShouldBeFalse();
    }

    [Fact]
    public async Task Signs_a_tenant_in_through_the_bff_with_an_httponly_cookie_and_no_token_in_the_answer()
    {
        var (email, tenant) = await ProvisionTenantAsync("bff-sign-in");
        using var browser = Browser();

        using var signIn = await SignInAsync(browser, email, tenant);

        signIn.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await signIn.Content.ReadAsStringAsync(Ct);
        body.ShouldNotContain("accessToken", Case.Insensitive);
        body.ShouldNotContain("refreshToken", Case.Insensitive);
        var cookie = SessionCookie(signIn);
        cookie.ShouldContain("httponly", Case.Insensitive);
        cookie.ShouldContain("secure", Case.Insensitive);
        cookie.ShouldContain("samesite=strict", Case.Insensitive);

        // The cookie alone says who the user is: the BFF adds the token.
        using var me = await browser.GetFromJsonAsync<JsonDocument>(new Uri("/api/v1/identity/me", UriKind.Relative), Ct);
        me!.RootElement.GetProperty("tenantId").GetString().ShouldBe(tenant);
        using var session = await browser.GetFromJsonAsync<JsonDocument>(new Uri("/bff/session", UriKind.Relative), Ct);
        session!.RootElement.GetProperty("isSignedIn").GetBoolean().ShouldBeTrue();

        // An unsafe call without the CSRF header is refused before it reaches the API.
        using var forged = await browser.PostAsJsonAsync(
            new Uri("/api/v1/identity/token/switch", UriKind.Relative), new { tenant, setDefault = false }, Ct);
        forged.StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        // The browser can't refresh: the BFF does it.
        using var refresh = new HttpRequestMessage(HttpMethod.Post, new Uri("/api/v1/identity/token/refresh", UriKind.Relative))
        {
            Content = JsonContent.Create(new { token = "t", refreshToken = "r" }),
        };
        refresh.Headers.Add(BffDefaults.CsrfHeader, "1");
        using var refreshed = await browser.SendAsync(refresh, Ct);
        refreshed.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Sign_out_revokes_the_session_in_the_api()
    {
        var (email, tenant) = await ProvisionTenantAsync("bff-sign-out");
        using var browser = Browser();
        using var signIn = await SignInAsync(browser, email, tenant);
        signIn.StatusCode.ShouldBe(HttpStatusCode.OK);
        var cookie = SessionCookie(signIn);
        var value = cookie[(CookieName.Length + 1)..cookie.IndexOf(';', StringComparison.Ordinal)];

        using var logout = new HttpRequestMessage(HttpMethod.Post, new Uri("/bff/logout", UriKind.Relative));
        logout.Headers.Add(BffDefaults.CsrfHeader, "1");
        using var loggedOut = await browser.SendAsync(logout, Ct);
        loggedOut.IsSuccessStatusCode.ShouldBeTrue($"sign-out answered {(int)loggedOut.StatusCode}");

        // The old cookie, replayed by another client, no longer opens anything.
        using var replay = Browser(handleCookies: false);
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri("/api/v1/identity/me", UriKind.Relative));
        request.Headers.Add("Cookie", $"{CookieName}={value}");
        using var response = await replay.SendAsync(request, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("tenant")]
    public async Task Refuses_to_start_without_a_known_app(string? app)
    {
        await using var factory = new WebAppFactory(_api, _webRoot, app);

        var error = Should.Throw<OptionsValidationException>(() => factory.CreateClient());

        error.Message.ShouldContain("Bff:App");
        await Task.CompletedTask;
    }

    [Theory]
    [InlineData("http://storage:9000", "http://storage:9000/")]
    [InlineData("https://storage.example.test", "https://storage.example.test/")]
    public void Reads_an_upstream_from_its_setting(string setting, string expected)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["STORAGE_UPSTREAM"] = setting })
            .Build();

        web::App.Web.WebPlatformSettings.Upstream(configuration, "STORAGE_UPSTREAM", "storage:9000").ShouldBe(expected);
    }

    [Theory]
    [InlineData("storage:9000")]
    [InlineData("ftp://storage:9000")]
    [InlineData("http://storage:9000/bucket")]
    [InlineData("http://user:secret@storage:9000")]
    public void Refuses_an_upstream_with_more_than_a_scheme_host_and_port(string setting)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["API_UPSTREAM"] = setting })
            .Build();

        Should.Throw<InvalidOperationException>(() => web::App.Web.WebPlatformSettings.Upstream(configuration, "API_UPSTREAM", "api"));
    }

    private const string PublicUrls = """{"dashboard":["https://app.example.com"],"admin":["https://admin.example.com"]}""";

    private static ConfigurationManager WebSettings(string app, params (string Key, string Value)[] more)
    {
        var configuration = new ConfigurationManager();
        configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["Bff:App"] = app, ["PLATFORM_PUBLIC_URLS"] = PublicUrls }
            .Concat(more.Select(m => new KeyValuePair<string, string?>(m.Key, m.Value))));
        web::App.Web.WebPlatformSettings.AddWebPlatformSettings(configuration);
        return configuration;
    }

    [Fact]
    public void Lets_the_admin_console_hand_over_to_the_dashboards_origin_from_the_platforms_urls()
    {
        var admin = WebSettings("admin");
        admin["Bff:Impersonation:Targets:dashboard:RedeemUrl"].ShouldBe("https://app.example.com/bff/impersonation/redeem");
        admin["Bff:Impersonation:Targets:dashboard:App"].ShouldBe("dashboard");
        admin["Bff:Impersonation:AllowedOrigins:0"].ShouldBeNull();

        var dashboard = WebSettings("dashboard");
        dashboard["Bff:Impersonation:AllowedOrigins:0"].ShouldBe("https://admin.example.com");
        dashboard["Bff:Impersonation:Targets:dashboard:RedeemUrl"].ShouldBeNull();
    }

    [Fact]
    public void Leaves_the_handoff_closed_without_urls_and_keeps_a_value_set_otherwise()
    {
        var closed = new ConfigurationManager();
        closed.AddInMemoryCollection(new Dictionary<string, string?> { ["Bff:App"] = "dashboard" });
        web::App.Web.WebPlatformSettings.AddWebPlatformSettings(closed);
        closed["Bff:Impersonation:AllowedOrigins:0"].ShouldBeNull();

        var set = WebSettings("dashboard", ("Bff:Impersonation:AllowedOrigins:0", "http://localhost:8091"));
        set["Bff:Impersonation:AllowedOrigins:0"].ShouldBe("http://localhost:8091");
        set["Bff:Impersonation:AllowedOrigins:1"].ShouldBeNull();
    }

    [Theory]
    [InlineData("http://admin.example.com")]
    [InlineData("https://admin.example.com/path")]
    [InlineData("https://user@admin.example.com")]
    [InlineData("https://admin.example.com?x=1")]
    public void Takes_no_origin_from_the_platforms_urls_that_is_not_an_https_origin(string origin)
    {
        var configuration = new ConfigurationManager();
        configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Bff:App"] = "dashboard",
            ["PLATFORM_PUBLIC_URLS"] = "{\"admin\":[\"" + origin + "\"],\"dashboard\":null}",
        });

        web::App.Web.WebPlatformSettings.AddWebPlatformSettings(configuration);

        configuration["Bff:Impersonation:AllowedOrigins:0"].ShouldBeNull();
    }

    [Fact]
    public void Takes_the_stamps_apps_when_no_upstream_is_set()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["PLATFORM_STAMP"] = "app-dev" })
            .Build();

        web::App.Web.WebPlatformSettings.Upstream(configuration, "API_UPSTREAM", "api").ShouldBe("http://ca-app-dev-api/");
        web::App.Web.WebPlatformSettings.Upstream(configuration, "STORAGE_UPSTREAM", "storage:9000")
            .ShouldBe("http://ca-app-dev-storage:9000/");
        web::App.Web.WebPlatformSettings.Upstream(new ConfigurationBuilder().Build(), "API_UPSTREAM", "api").ShouldBeNull();
    }

    private HttpClient Browser(bool handleCookies = true) => WebApps.Browser(_web, handleCookies);

    private static string SessionCookie(HttpResponseMessage response) => WebApps.SessionCookie(response);

    private static Task<HttpResponseMessage> SignInAsync(HttpClient browser, string email, string tenant, string? app = null) =>
        WebApps.SignInAsync(browser, email, tenant, app, Ct);

    private Task<(string Email, string Tenant)> ProvisionTenantAsync(string prefix) => WebApps.ProvisionTenantAsync(_api, prefix, Ct);
}
