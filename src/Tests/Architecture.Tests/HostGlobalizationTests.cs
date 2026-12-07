using Shouldly;
using Xunit;

namespace Architecture.Tests;

/// <summary>
/// The hosts run in the chiseled runtime image, which has no ICU. Without these two settings the migrator and the API exit at
/// startup ("Only the invariant culture is supported in globalization-invariant mode").
/// </summary>
public class HostGlobalizationTests
{
    [Fact]
    public void Host_projects_run_invariant_and_may_create_named_cultures()
    {
        string hostDir = FindHostDirectory();
        string props = File.ReadAllText(Path.Combine(hostDir, "Directory.Build.props"));

        props.ShouldContain("<InvariantGlobalization>true</InvariantGlobalization>");
        props.ShouldContain("<PredefinedCulturesOnly>false</PredefinedCulturesOnly>");

        // A host project must not switch either setting off again.
        foreach (string csproj in Directory.EnumerateFiles(hostDir, "*.csproj", SearchOption.AllDirectories))
        {
            string text = File.ReadAllText(csproj);
            text.ShouldNotContain("<InvariantGlobalization>false", customMessage: csproj);
            text.ShouldNotContain("<PredefinedCulturesOnly>true", customMessage: csproj);
        }
    }

    [Fact]
    public void Built_host_runtime_config_is_invariant_and_allows_named_cultures()
    {
        string path = Path.Combine(AppContext.BaseDirectory, "App.Api.runtimeconfig.json");
        File.Exists(path).ShouldBeTrue(path);

        using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path));
        var config = doc.RootElement.GetProperty("runtimeOptions").GetProperty("configProperties");

        config.GetProperty("System.Globalization.Invariant").GetBoolean().ShouldBeTrue();
        config.GetProperty("System.Globalization.PredefinedCulturesOnly").GetBoolean().ShouldBeFalse();
    }

    private static string FindHostDirectory()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            string candidate = Path.Combine(dir.FullName, "src", "Host");
            if (Directory.Exists(candidate))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        throw new DirectoryNotFoundException("src/Host not found above " + AppContext.BaseDirectory);
    }
}
