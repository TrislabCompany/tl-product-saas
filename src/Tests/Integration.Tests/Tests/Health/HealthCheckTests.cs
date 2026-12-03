using Integration.Tests.Infrastructure;

namespace Integration.Tests.Tests.Health;

[Collection(TrislabCollectionDefinition.Name)]
public sealed class HealthCheckTests
{
    private readonly TrislabWebApplicationFactory _factory;

    public HealthCheckTests(TrislabWebApplicationFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task LivenessEndpoint_Should_Return200_When_AppIsRunning()
    {
        using var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/health/live");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task ReadinessEndpoint_Should_Return200_When_AllDependenciesHealthy()
    {
        using var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/health/ready");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    // The API answers nothing anonymous at its root (D-46): the fallback policy asks for a sign-in, as on every route
    // that doesn't allow anonymous callers, so a stranger learns nothing there; the platform probes /healthz and /readyz.
    [Fact]
    public async Task RootEndpoint_Should_Answer_Nothing_To_An_Anonymous_Caller()
    {
        using var client = _factory.CreateClient();

        var response = await client.GetAsync("/");

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await response.Content.ReadAsStringAsync()).ShouldNotContain("hello", Case.Insensitive);
    }
}
