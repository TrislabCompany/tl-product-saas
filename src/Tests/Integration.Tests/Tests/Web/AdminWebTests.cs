using System.Text.Json;
using Integration.Tests.Infrastructure;
using Trislab.Framework.Bff;

namespace Integration.Tests.Tests.Web;

/// <summary>
/// The admin console's web app (src/Host/App.Web with Bff:App=admin) in front of the API (D-46 of tl-product-ideas):
/// a product admin signs in through its BFF and holds only its cookie, no tenant's account gets in, and a product
/// admin still looks into a customer's tenant with the tenant header, read-only (D-44).
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class AdminWebTests : IAsyncLifetime
{
    private readonly TrislabWebApplicationFactory _api;
    private readonly string _webRoot = Directory.CreateTempSubdirectory("admin-wwwroot-").FullName;
    private WebAppFactory _web = default!;

    public AdminWebTests(TrislabWebApplicationFactory api)
    {
        _api = api;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await File.WriteAllTextAsync(Path.Combine(_webRoot, "index.html"), "<!doctype html><title>admin</title>", Ct);
        _web = new WebAppFactory(_api, _webRoot, "admin");
    }

    public async ValueTask DisposeAsync()
    {
        await _web.DisposeAsync();
        Directory.Delete(_webRoot, recursive: true);
    }

    [Fact]
    public async Task Signs_a_product_admin_in_through_the_bff_with_an_httponly_cookie_and_no_token_in_the_answer()
    {
        using var browser = WebApps.Browser(_web);

        // The page names neither the app nor a tenant: the BFF says admin, and a product admin always opens root.
        using var signIn = await WebApps.SignInAsync(browser, TestConstants.RootAdminEmail, tenant: null, app: null, Ct);

        signIn.StatusCode.ShouldBe(HttpStatusCode.OK, await signIn.Content.ReadAsStringAsync(Ct));
        var body = await signIn.Content.ReadAsStringAsync(Ct);
        body.ShouldNotContain("accessToken", Case.Insensitive);
        body.ShouldNotContain("refreshToken", Case.Insensitive);
        WebApps.SessionCookie(signIn).ShouldContain("httponly", Case.Insensitive);

        using var me = await browser.GetFromJsonAsync<JsonDocument>(new Uri("/api/v1/identity/me", UriKind.Relative), Ct);
        me!.RootElement.GetProperty("tenantId").GetString().ShouldBe(TestConstants.RootTenantId);
    }

    [Fact]
    public async Task Names_the_app_itself_so_a_tenants_account_cannot_sign_in_to_the_console()
    {
        var (email, tenant) = await WebApps.ProvisionTenantAsync(_api, "bff-admin-refuse", Ct);
        using var browser = WebApps.Browser(_web);

        // The browser's word for the app is dropped: the BFF sends admin, and the API keeps a tenant's account out.
        using var signIn = await WebApps.SignInAsync(browser, email, tenant, app: "dashboard", Ct);

        signIn.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        signIn.Headers.Contains("Set-Cookie").ShouldBeFalse();
    }

    [Fact]
    public async Task Passes_the_tenant_header_on_so_a_product_admin_reads_a_tenant_but_never_writes_there()
    {
        var (_, tenant) = await WebApps.ProvisionTenantAsync(_api, "bff-admin-look", Ct);
        using var browser = WebApps.Browser(_web);
        using var signIn = await WebApps.SignInAsync(browser, TestConstants.RootAdminEmail, tenant: null, app: null, Ct);
        signIn.StatusCode.ShouldBe(HttpStatusCode.OK);

        using var read = new HttpRequestMessage(HttpMethod.Get, new Uri("/api/v1/identity/users/search?PageNumber=1&PageSize=10", UriKind.Relative));
        read.Headers.Add("tenant", tenant);
        using var users = await browser.SendAsync(read, Ct);
        users.StatusCode.ShouldBe(HttpStatusCode.OK, await users.Content.ReadAsStringAsync(Ct));
        (await users.Content.ReadAsStringAsync(Ct)).ShouldContain($"{tenant}-admin@tenant.com");

        using var write = new HttpRequestMessage(HttpMethod.Post, new Uri("/api/v1/identity/invitations", UriKind.Relative))
        {
            Content = JsonContent.Create(new { email = $"someone-{Guid.NewGuid():N}@example.com" }),
        };
        write.Headers.Add("tenant", tenant);
        write.Headers.Add(BffDefaults.CsrfHeader, "1");
        using var refused = await browser.SendAsync(write, Ct);
        refused.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }
}
