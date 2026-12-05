using System.Text.Json;
using Integration.Tests.Infrastructure;
using Trislab.Framework.Bff;

namespace Integration.Tests.Tests.Web;

/// <summary>
/// An impersonation through the two BFFs (D-44, D-46): the admin console's BFF keeps the token of a started
/// impersonation, hands it to the dashboard's BFF with a one-time code, and ends it, restoring the admin's own session.
/// The browser holds cookies only, and the dashboard's redeem route refuses a page of another origin.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class ImpersonationHandoffTests : IAsyncLifetime
{
    private const string AdminOrigin = "https://admin.test";

    private readonly TrislabWebApplicationFactory _api;
    private readonly string _adminRoot = Directory.CreateTempSubdirectory("impersonation-admin-").FullName;
    private readonly string _dashboardRoot = Directory.CreateTempSubdirectory("impersonation-dashboard-").FullName;
    private WebAppFactory _admin = default!;
    private WebAppFactory _dashboard = default!;

    public ImpersonationHandoffTests(TrislabWebApplicationFactory api)
    {
        _api = api;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await File.WriteAllTextAsync(Path.Combine(_adminRoot, "index.html"), "<!doctype html><title>admin</title>", Ct);
        await File.WriteAllTextAsync(Path.Combine(_dashboardRoot, "index.html"), "<!doctype html><title>dashboard</title>", Ct);
        _admin = new WebAppFactory(_api, _adminRoot, "admin", new Dictionary<string, string?>
        {
            ["Bff:Impersonation:Targets:dashboard:RedeemUrl"] = "https://dashboard.test/bff/impersonation/redeem",
            ["Bff:Impersonation:Targets:dashboard:App"] = "dashboard",
        });
        _dashboard = new WebAppFactory(_api, _dashboardRoot, "dashboard", new Dictionary<string, string?>
        {
            ["Bff:Impersonation:AllowedOrigins:0"] = AdminOrigin,
        });
    }

    public async ValueTask DisposeAsync()
    {
        await _admin.DisposeAsync();
        await _dashboard.DisposeAsync();
        Directory.Delete(_adminRoot, recursive: true);
        Directory.Delete(_dashboardRoot, recursive: true);
    }

    [Fact]
    public async Task Starts_in_the_admin_console_hands_over_to_the_dashboard_and_ends_there()
    {
        var (adminBrowser, dashboardBrowser, request) = await ApprovedRequestAsync("hand-over");
        using var _1 = adminBrowser;
        using var _2 = dashboardBrowser;

        using var start = await PostAsync(adminBrowser, "/api/v1/identity/impersonation/start", new { requestId = request.RequestId, durationMinutes = (int?)null });
        start.StatusCode.ShouldBe(HttpStatusCode.OK, await start.Content.ReadAsStringAsync(Ct));
        var startBody = await start.Content.ReadAsStringAsync(Ct);
        startBody.ShouldNotContain("accessToken", Case.Insensitive);
        startBody.ShouldNotContain("refreshToken", Case.Insensitive);
        (await SessionAsync(adminBrowser)).ShouldBeTrue("the admin console's session reports the impersonation");

        // The BFF asks the API for a one-time code for the dashboard; the page never names an address.
        using var handoff = await PostAsync(adminBrowser, "/bff/impersonation/handoff", new { target = "dashboard" });
        handoff.StatusCode.ShouldBe(HttpStatusCode.OK, await handoff.Content.ReadAsStringAsync(Ct));
        using var handoffBody = JsonDocument.Parse(await handoff.Content.ReadAsStringAsync(Ct));
        handoffBody.RootElement.GetProperty("url").GetString().ShouldBe("https://dashboard.test/bff/impersonation/redeem");
        var code = handoffBody.RootElement.GetProperty("code").GetString()!;

        // The browser posts the code in a form from the admin console's page to the dashboard's BFF.
        using var redeem = await RedeemAsync(dashboardBrowser, code, AdminOrigin);
        ((int)redeem.StatusCode).ShouldBeLessThan(400, await redeem.Content.ReadAsStringAsync(Ct));
        WebApps.SessionCookie(redeem).ShouldContain("httponly", Case.Insensitive);
        (await SessionAsync(dashboardBrowser)).ShouldBeTrue("the dashboard's session reports the impersonation");

        // The same code, replayed, opens nothing.
        using var replayBrowser = WebApps.Browser(_dashboard);
        using var replay = await RedeemAsync(replayBrowser, code, AdminOrigin);
        replay.Headers.TryGetValues("Set-Cookie", out var replayCookies).ShouldBeFalse(replayCookies is null ? "" : string.Join(";", replayCookies));
        (await SessionAsync(replayBrowser)).ShouldBeFalse();

        // Ending in the dashboard ends the impersonation there: the admin has no dashboard session to return to.
        using var end = await PostAsync(dashboardBrowser, "/api/v1/identity/impersonation/end", new { });
        end.StatusCode.ShouldBe(HttpStatusCode.OK, await end.Content.ReadAsStringAsync(Ct));
        using var endBody = JsonDocument.Parse(await end.Content.ReadAsStringAsync(Ct));
        endBody.RootElement.GetProperty("restored").GetBoolean().ShouldBeFalse();
    }

    [Fact]
    public async Task Ending_in_the_admin_console_restores_the_admins_own_session()
    {
        var (adminBrowser, dashboardBrowser, request) = await ApprovedRequestAsync("restore");
        using var _1 = adminBrowser;
        using var _2 = dashboardBrowser;

        using var start = await PostAsync(adminBrowser, "/api/v1/identity/impersonation/start", new { requestId = request.RequestId, durationMinutes = (int?)null });
        start.StatusCode.ShouldBe(HttpStatusCode.OK, await start.Content.ReadAsStringAsync(Ct));
        (await SessionAsync(adminBrowser)).ShouldBeTrue();

        using var end = await PostAsync(adminBrowser, "/api/v1/identity/impersonation/end", new { });
        end.StatusCode.ShouldBe(HttpStatusCode.OK, await end.Content.ReadAsStringAsync(Ct));
        using var endBody = JsonDocument.Parse(await end.Content.ReadAsStringAsync(Ct));
        endBody.RootElement.GetProperty("restored").GetBoolean().ShouldBeTrue();

        (await SessionAsync(adminBrowser)).ShouldBeFalse();
        using var me = await adminBrowser.GetFromJsonAsync<JsonDocument>(new Uri("/api/v1/identity/me", UriKind.Relative), Ct);
        me!.RootElement.GetProperty("tenantId").GetString().ShouldBe(TestConstants.RootTenantId);
    }

    [Fact]
    public async Task Refuses_a_handoff_posted_from_an_origin_that_is_not_allowed()
    {
        var (adminBrowser, dashboardBrowser, request) = await ApprovedRequestAsync("origin");
        using var _1 = adminBrowser;
        using var _2 = dashboardBrowser;
        (await PostAsync(adminBrowser, "/api/v1/identity/impersonation/start", new { requestId = request.RequestId, durationMinutes = (int?)null }))
            .StatusCode.ShouldBe(HttpStatusCode.OK);
        using var handoff = await PostAsync(adminBrowser, "/bff/impersonation/handoff", new { target = "dashboard" });
        using var handoffBody = JsonDocument.Parse(await handoff.Content.ReadAsStringAsync(Ct));
        var code = handoffBody.RootElement.GetProperty("code").GetString()!;

        using var forged = await RedeemAsync(dashboardBrowser, code, "https://evil.test");

        ((int)forged.StatusCode).ShouldBeGreaterThanOrEqualTo(400);
        forged.Headers.TryGetValues("Set-Cookie", out var cookies).ShouldBeFalse(cookies is null ? "" : string.Join(";", cookies));
        (await SessionAsync(dashboardBrowser)).ShouldBeFalse();

        // The code was not spent by the refused post: the allowed origin still redeems it.
        using var allowed = await RedeemAsync(dashboardBrowser, code, AdminOrigin);
        ((int)allowed.StatusCode).ShouldBeLessThan(400, await allowed.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task Closes_the_redeem_route_when_the_dashboard_lists_no_admin_origin()
    {
        await using var closed = new WebAppFactory(_api, _dashboardRoot, "dashboard");
        using var browser = WebApps.Browser(closed);

        using var redeem = await RedeemAsync(browser, "any-code", AdminOrigin);

        redeem.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    // A tenant user and a product admin, each in their own BFF, and an approved request of the admin for that user.
    private async Task<(HttpClient Admin, HttpClient Dashboard, (string RequestId, string UserId) Request)> ApprovedRequestAsync(string prefix)
    {
        var (email, tenant) = await WebApps.ProvisionTenantAsync(_api, prefix, Ct);
        var admin = WebApps.Browser(_admin);
        var dashboard = WebApps.Browser(_dashboard);
        (await WebApps.SignInAsync(admin, TestConstants.RootAdminEmail, tenant: null, app: null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await WebApps.SignInAsync(dashboard, email, tenant, app: null, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        using var me = await dashboard.GetFromJsonAsync<JsonDocument>(new Uri("/api/v1/identity/me", UriKind.Relative), Ct);
        var userId = me!.RootElement.GetProperty("id").GetString()!;

        using var asked = await PostAsync(admin, "/api/v1/identity/impersonation/requests",
            new { targetUserId = userId, targetTenantId = tenant, reason = "Customer ticket 4821, integration test" });
        asked.StatusCode.ShouldBe(HttpStatusCode.OK, await asked.Content.ReadAsStringAsync(Ct));
        using var requestBody = JsonDocument.Parse(await asked.Content.ReadAsStringAsync(Ct));
        var requestId = requestBody.RootElement.GetProperty("id").GetString()!;

        using var approved = await PostAsync(dashboard, $"/api/v1/identity/impersonation/requests/{requestId}/approve", new { });
        approved.StatusCode.ShouldBe(HttpStatusCode.OK, await approved.Content.ReadAsStringAsync(Ct));
        return (admin, dashboard, (requestId, userId));
    }

    private static Task<HttpResponseMessage> PostAsync(HttpClient browser, string path, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, new Uri(path, UriKind.Relative)) { Content = JsonContent.Create(body) };
        request.Headers.Add(BffDefaults.CsrfHeader, "1");
        return browser.SendAsync(request, Ct);
    }

    /// <summary>The form a page of the admin console posts: the code, from that page's origin.</summary>
    private static Task<HttpResponseMessage> RedeemAsync(HttpClient browser, string code, string origin)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, new Uri("/bff/impersonation/redeem", UriKind.Relative))
        {
            Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("code", code)]),
        };
        request.Headers.Add("Origin", origin);
        return browser.SendAsync(request, Ct);
    }

    private static async Task<bool> SessionAsync(HttpClient browser)
    {
        using var session = await browser.GetFromJsonAsync<JsonDocument>(new Uri("/bff/session", UriKind.Relative), Ct);
        return session!.RootElement.GetProperty("impersonating").GetBoolean();
    }
}
