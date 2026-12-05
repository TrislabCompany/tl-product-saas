using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Trislab.Framework.Web.Observability.Logging.Serilog;

namespace Integration.Tests.Tests.Health;

/// <summary>
/// D-48: the product's own settings, <c>appsettings.json</c> of the API, together with the framework's logging write
/// each line once, as JSON with the environment, stamp and trace id in a deployed environment, and never with a
/// person's e-mail address. A console sink back in the settings would write every line twice.
/// </summary>
public sealed class LogContractTests
{
    [Fact]
    public void ProductionLog_Should_BeOneJsonLinePerEvent_WithoutEmail()
    {
        var marker = $"contract-{Guid.NewGuid():N}";
        var original = Console.Out;
        using var captured = new StringWriter();
        Console.SetOut(captured);
        try
        {
            var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
            builder.Configuration.AddJsonFile(Path.Combine(AppContext.BaseDirectory, "appsettings.json"), optional: false);
            builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["PLATFORM_ENVIRONMENT"] = "sandbox",
                ["PLATFORM_STAMP"] = "stamp-1",
            });
            builder.Services.AddHttpContextAccessor();
            builder.AddTrislabLogging();

            using var host = builder.Build();
            var logger = host.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Contract");
#pragma warning disable CA1848, CA1873 // a one-off line in a test
            logger.LogInformation("{Marker} sent to {Recipient} for {TenantId}", marker, "jan.skof@example.com", "acme");
            logger.LogInformation("{Marker} signed in {UserEmail}", marker, "jan.skof@example.com");
#pragma warning restore CA1848, CA1873
        }
        finally
        {
            Console.SetOut(original);
        }

        var lines = captured.ToString()
            .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(l => l.Contains(marker, StringComparison.Ordinal))
            .ToList();

        lines.Count.ShouldBe(2, "each event is written once: the framework owns the console sink");
        foreach (var line in lines)
        {
            using var json = JsonDocument.Parse(line);
            json.RootElement.GetProperty("Environment").GetString().ShouldBe("sandbox");
            json.RootElement.GetProperty("Stamp").GetString().ShouldBe("stamp-1");
        }

        string.Join("\n", lines).ShouldNotContain("jan.skof", Case.Insensitive);
        string.Join("\n", lines).ShouldContain("acme");
    }
}
