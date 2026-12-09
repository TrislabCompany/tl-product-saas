using System.Text.Json;
using Integration.Tests.Infrastructure;
using Trislab.Modules.InvoiceDocuments.Contracts.Authorization;

namespace Integration.Tests.Tests.InvoiceDocuments;

/// <summary>
/// The framework's InvoiceDocuments module and its Slovenian rule pack in this starter: the migrator creates the
/// schema, the host serves the endpoints behind the module's permissions, a Slovenian invoice is issued and printed,
/// and each tenant sees only its own documents. The module's own rules are tested in tl-framework. The demo data of
/// each demo tenant is made by the migrator and checked by scripts/smoke-test.sh.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class InvoiceDocumentsWiringTests(TrislabWebApplicationFactory factory)
{
    private const string Base = "/api/v1/invoice-documents";

    private readonly AuthHelper _auth = new(factory);

    [Fact]
    public async Task An_Administrator_Issues_A_Slovenian_Invoice_And_Prints_It()
    {
        using var admin = await _auth.CreateRootAdminClientAsync();

        var documentId = await IssueInvoiceAsync(admin);

        using var get = await admin.GetAsync($"{Base}/documents/{documentId}");
        get.StatusCode.ShouldBe(HttpStatusCode.OK, await get.Content.ReadAsStringAsync());
        var document = await get.Content.ReadFromJsonAsync<JsonElement>();
        // The Slovenian pack numbers an invoice RAC-<year>-<n>.
        (document.GetProperty("number").GetString() ?? "").ShouldMatch(@"^RAC-\d{4}-\d{5}$");

        using var pdf = await admin.GetAsync($"{Base}/documents/{documentId}/pdf");
        pdf.StatusCode.ShouldBe(HttpStatusCode.OK);
        pdf.Content.Headers.ContentType?.MediaType.ShouldBe("application/pdf");
        (await pdf.Content.ReadAsByteArrayAsync())[..4].ShouldBe("%PDF"u8.ToArray());
    }

    [Fact]
    public async Task A_Document_Of_One_Tenant_Is_Invisible_To_Another()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var documentId = await IssueInvoiceAsync(root);
        var tenantId = $"invdocs-{Guid.NewGuid():N}"[..16];
        var adminEmail = $"{tenantId}-admin@tenant.com";

        using var create = await root.PostAsJsonAsync(TestConstants.TenantsBasePath, new
        {
            id = tenantId,
            name = $"Tenant {tenantId}",
            connectionString = (string?)null,
            adminEmail,
            adminPassword = TestConstants.DefaultPassword,
            issuer = $"{tenantId}.issuer",
        });
        create.StatusCode.ShouldBe(HttpStatusCode.Created, await create.Content.ReadAsStringAsync());
        await TenantProvisioningWait.WaitForProvisioningAsync(root, tenantId);
        using var other = await SignInWithRetryAsync(adminEmail, TestConstants.DefaultPassword, tenantId);

        using var crossGet = await other.GetAsync($"{Base}/documents/{documentId}");
        using var list = await other.GetAsync($"{Base}/documents?pageSize=50");

        crossGet.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        list.StatusCode.ShouldBe(HttpStatusCode.OK, await list.Content.ReadAsStringAsync());
        (await list.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("totalCount").GetInt32().ShouldBe(0);
    }

    [Fact]
    public async Task A_User_Without_The_Permissions_Gets_403_And_An_Anonymous_Caller_401()
    {
        using var admin = await _auth.CreateRootAdminClientAsync();
        var user = await TestUsers.InviteAndAcceptAsync(factory, admin, "noinvoices");
        using var client = await _auth.CreateAuthenticatedClientAsync(user.Email, user.Password);
        using var anonymous = factory.CreateClient();

        using var forbidden = await client.GetAsync($"{Base}/documents");
        using var unauthorized = await anonymous.GetAsync($"{Base}/documents");

        forbidden.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        unauthorized.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_User_With_Only_The_View_Permission_Reads_But_Cannot_Create_Issue_Or_Mark_Paid()
    {
        using var admin = await _auth.CreateRootAdminClientAsync();
        await IssueInvoiceAsync(admin);
        var user = await TestUsers.InviteAndAcceptAsync(factory, admin, "invoiceviewer");

        using var role = await admin.PostAsJsonAsync("/api/v1/identity/roles", new { id = "", name = $"InvoiceViewer-{Guid.NewGuid():N}"[..24], description = "View invoice documents only" });
        role.IsSuccessStatusCode.ShouldBeTrue(await role.Content.ReadAsStringAsync());
        var created = await role.Content.ReadFromJsonAsync<JsonElement>();
        var roleId = created.GetProperty("id").GetString()!;
        var roleName = created.GetProperty("name").GetString()!;
        using var grant = await admin.PutAsJsonAsync($"/api/v1/identity/{roleId}/permissions", new { roleId, permissions = new[] { InvoiceDocumentsPermissions.Documents.View } });
        grant.StatusCode.ShouldBe(HttpStatusCode.OK, $"{grant.StatusCode} {await grant.Content.ReadAsStringAsync()}");
        using var assign = await admin.PostAsJsonAsync($"/api/v1/identity/users/{user.UserId}/roles", new
        {
            userId = user.UserId,
            userRoles = new[] { new { roleId, roleName, description = (string?)null, enabled = true } },
        });
        assign.IsSuccessStatusCode.ShouldBeTrue(await assign.Content.ReadAsStringAsync());

        using var viewer = await _auth.CreateAuthenticatedClientAsync(user.Email, user.Password);
        var id = Guid.NewGuid();

        using var list = await viewer.GetAsync($"{Base}/documents");
        using var create = await viewer.PostAsJsonAsync($"{Base}/documents", new { type = "Invoice", customerId = id, lines = Array.Empty<object>() });
        using var issue = await viewer.PostAsJsonAsync($"{Base}/documents/{id}/issue", new { });
        using var paid = await viewer.PostAsJsonAsync($"{Base}/documents/{id}/mark-paid", new { });

        list.StatusCode.ShouldBe(HttpStatusCode.OK, await list.Content.ReadAsStringAsync());
        create.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        issue.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        paid.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>Sets a Slovenian issuer, makes a Slovenian customer and an item, then drafts and issues one invoice.</summary>
    private static async Task<Guid> IssueInvoiceAsync(HttpClient admin)
    {
        // The tax numbers below only pass the Slovenian checksum; they are made up.
        using var issuer = await admin.PutAsJsonAsync($"{Base}/settings/issuer", new
        {
            name = "Wiring Test d.o.o.",
            addressLine = "Demo street 1",
            postalCode = "1000",
            city = "Ljubljana",
            countryCode = "SI",
            taxNumber = "SI12345679",
            iban = "SI56 0000 0000 0000 000",
            email = "billing@example.com",
            defaultCurrency = "EUR",
            defaultPaymentTermDays = 15,
        });
        issuer.IsSuccessStatusCode.ShouldBeTrue(await issuer.Content.ReadAsStringAsync());

        using var party = await admin.PostAsJsonAsync("/api/v1/parties", new
        {
            kind = "Organization",
            name = $"Wiring Customer {Guid.NewGuid():N}",
            email = $"{Guid.NewGuid():N}@wiring-test.example",
            taxNumber = "SI10000011",
            addressLine = "Sample road 10",
            postalCode = "2000",
            city = "Maribor",
            countryCode = "SI",
            allowDuplicate = true,
        });
        party.IsSuccessStatusCode.ShouldBeTrue(await party.Content.ReadAsStringAsync());
        var partyId = await party.Content.ReadFromJsonAsync<Guid>();

        using var customer = await admin.PostAsJsonAsync($"{Base}/customers", new { partyId, note = (string?)null });
        customer.IsSuccessStatusCode.ShouldBeTrue(await customer.Content.ReadAsStringAsync());

        using var item = await admin.PostAsJsonAsync($"{Base}/items", new { name = "Consulting", description = (string?)null, unit = "h", unitPrice = 60m, taxCode = "S" });
        item.IsSuccessStatusCode.ShouldBeTrue(await item.Content.ReadAsStringAsync());
        var itemId = await item.Content.ReadFromJsonAsync<Guid>();

        using var draft = await admin.PostAsJsonAsync($"{Base}/documents", new
        {
            type = "Invoice",
            customerId = partyId,
            lines = new[] { new { itemId, quantity = 2m } },
        });
        draft.IsSuccessStatusCode.ShouldBeTrue(await draft.Content.ReadAsStringAsync());
        var documentId = await draft.Content.ReadFromJsonAsync<Guid>();

        using var issue = await admin.PostAsJsonAsync($"{Base}/documents/{documentId}/issue", new { });
        issue.IsSuccessStatusCode.ShouldBeTrue(await issue.Content.ReadAsStringAsync());
        return documentId;
    }

    private async Task<HttpClient> SignInWithRetryAsync(string email, string password, string tenant)
    {
        for (int i = 0; i < 30; i++)
        {
            try
            {
                return await _auth.CreateAuthenticatedClientAsync(email, password, tenant);
            }
            catch (HttpRequestException) when (i < 29)
            {
                await Task.Delay(1000);
            }
        }

        return await _auth.CreateAuthenticatedClientAsync(email, password, tenant);
    }
}
