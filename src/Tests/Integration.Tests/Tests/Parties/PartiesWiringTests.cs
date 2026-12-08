using System.Text.Json;
using Integration.Tests.Infrastructure;

namespace Integration.Tests.Tests.Parties;

/// <summary>
/// The framework's Parties module in this starter: the migrator creates its schema, the host serves its
/// endpoints behind its permissions, and a party can be created and read back. The module's own rules (duplicates,
/// tenant isolation, events) are tested in tl-framework.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class PartiesWiringTests(TrislabWebApplicationFactory factory)
{
    private const string PartiesPath = "/api/v1/parties";

    private readonly AuthHelper _auth = new(factory);

    [Fact]
    public async Task An_Administrator_Creates_A_Party_And_Lists_It()
    {
        using var admin = await _auth.CreateRootAdminClientAsync();
        var name = $"Wiring Test {Guid.NewGuid():N}";

        using var create = await admin.PostAsJsonAsync(PartiesPath, new { kind = "Organization", name, email = $"{Guid.NewGuid():N}@wiring-test.example", allowDuplicate = true });
        create.IsSuccessStatusCode.ShouldBeTrue(await create.Content.ReadAsStringAsync());

        using var list = await admin.GetAsync($"{PartiesPath}?search={Uri.EscapeDataString(name)}");
        list.StatusCode.ShouldBe(HttpStatusCode.OK, await list.Content.ReadAsStringAsync());
        var page = await list.Content.ReadFromJsonAsync<JsonElement>();
        page.GetProperty("totalCount").GetInt32().ShouldBe(1);
    }

    [Fact]
    public async Task A_User_Without_The_Permission_Gets_403()
    {
        using var admin = await _auth.CreateRootAdminClientAsync();
        var user = await TestUsers.InviteAndAcceptAsync(factory, admin, "noparties");
        using var client = await _auth.CreateAuthenticatedClientAsync(user.Email, user.Password);

        using var response = await client.GetAsync(PartiesPath);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }
}
