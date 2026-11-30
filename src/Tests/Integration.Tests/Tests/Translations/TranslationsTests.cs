using System.Text.Json;
using Integration.Tests.Infrastructure;

namespace Integration.Tests.Tests.Translations;

/// <summary>
/// The framework's Translations module in this starter: the migrator creates its table, both front ends read
/// a namespace's overrides without signing in and revalidate them with the ETag, and the root operator
/// manages them. The module's own rules (a tenant Admin gets 403, the caches) are tested in tl-framework.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class TranslationsTests(TrislabWebApplicationFactory factory)
{
    private const string Overrides = "/api/v1/translations/overrides";

    private readonly AuthHelper _auth = new(factory);

    [Fact]
    public async Task A_Front_End_Reads_A_Namespace_Without_Signing_In_And_Revalidates_It()
    {
        using var client = factory.CreateClient();
        var url = $"{Overrides}?lng=sl-SI&ns=dashboard.test-{Guid.NewGuid():N}";

        using var first = await client.GetAsync(url);
        first.StatusCode.ShouldBe(HttpStatusCode.OK, await first.Content.ReadAsStringAsync());
        (await first.Content.ReadAsStringAsync()).ShouldBe("{}");
        first.Headers.ETag.ShouldNotBeNull();

        using var again = new HttpRequestMessage(HttpMethod.Get, url);
        again.Headers.IfNoneMatch.Add(first.Headers.ETag);
        using var second = await client.SendAsync(again);
        second.StatusCode.ShouldBe(HttpStatusCode.NotModified);
    }

    [Fact]
    public async Task The_Root_Operator_Changes_A_Text_And_The_Front_End_Sees_It()
    {
        using var root = await _auth.CreateRootAdminClientAsync();
        var ns = $"admin.test-{Guid.NewGuid():N}";

        using var set = await root.PutAsJsonAsync(Overrides, new { culture = "sl-SI", @namespace = ns, key = "title", value = "Nadzorna plošča" });
        set.StatusCode.ShouldBe(HttpStatusCode.OK, await set.Content.ReadAsStringAsync());

        using var anonymous = factory.CreateClient();
        var texts = await anonymous.GetFromJsonAsync<Dictionary<string, string>>($"{Overrides}?lng=sl-SI&ns={ns}");
        texts!["title"].ShouldBe("Nadzorna plošča");

        var id = (await set.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var delete = await root.DeleteAsync($"{Overrides}/{id}");
        delete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }
}
