using App.Api.Platform;
using Integration.Tests.Infrastructure;
using Microsoft.Extensions.Configuration;
using Trislab.Framework.Testing;

namespace Integration.Tests.Tests.Health;

/// <summary>
/// The settings manifest of the API (<c>src/Host/App.Api/config-manifest.json</c>, D-47) against the host: every option
/// property is listed, every option is validated at start, the settings a stamp must give are given, and the shipped
/// files hold only defaults. Needs the shared host for its registrations.
/// </summary>
[Collection(TrislabCollectionDefinition.Name)]
public sealed class ConfigManifestTests(TrislabWebApplicationFactory factory)
{
    private static string HostDirectory()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "src", "Host", "App.Api");
            if (File.Exists(Path.Combine(candidate, "config-manifest.json")))
            {
                return candidate;
            }

            directory = directory.Parent;
        }

        throw new InvalidOperationException("Could not locate src/Host/App.Api from the test output directory.");
    }

    // src/Host/App.Api -> the repository root.
    private static string RepositoryRoot() => Path.GetFullPath(Path.Combine(HostDirectory(), "..", "..", ".."));

    // Options classes whose section is not their type name and that have no SectionName constant.
    private static readonly Dictionary<string, string> SectionsByTypeName = new(StringComparer.Ordinal)
    {
        ["FilesOptions"] = "Files",
        ["PasswordPolicyOptions"] = "PasswordPolicy",
        ["S3StorageOptions"] = "Storage:S3",
    };

    private static ConfigManifest Manifest() => ConfigManifest.Load(Path.Combine(HostDirectory(), "config-manifest.json"));

    [Fact]
    public void Manifest_Should_ListEveryOptionProperty_And_NothingElse()
    {
        ConfigManifestChecks.Assert(ConfigManifestChecks.OptionsMatchManifest(
            Manifest(),
            factory.HostServices!,
            ConfigManifestChecks.RegisteredOptionsTypes(factory.HostServices!)
                .Where(t => SectionsByTypeName.ContainsKey(t.Name))
                .ToDictionary(t => t, t => SectionsByTypeName[t.Name])));
    }

    [Fact]
    public void ConfigurationDocs_Should_HoldTheTableOfTheManifest()
    {
        // Run with UPDATE_CONFIG_DOCS=1 to rewrite the table between the markers.
        ConfigManifestChecks.Assert(ConfigManifestChecks.DocsTableMatchesManifest(
            Manifest(), Path.Combine(RepositoryRoot(), "docs", "configuration.md"), "api"));
    }

    [Fact]
    public void Manifest_Should_DescribeEverySetting()
    {
        ConfigManifestChecks.Assert(ConfigManifestChecks.SettingsHaveDescriptions(Manifest()));
    }

    [Fact]
    public void Options_Should_BeValidatedOnStart_When_TheHostRegistersThem()
    {
        ConfigManifestChecks.Assert(ConfigManifestChecks.OptionsNotValidatedOnStart(factory.HostServices!));
    }

    [Fact]
    public void ShippedFiles_Should_HoldOnlyDefaults_And_NoFileOfADeployedEnvironment()
    {
        ConfigManifestChecks.Assert(ConfigManifestChecks.DevelopmentValuesStayInDevelopment(Manifest(), HostDirectory()));
    }

    [Theory]
    [InlineData("dev")]
    [InlineData("test")]
    [InlineData("prod")]
    public void Stamp_Should_GiveEveryRequiredSetting_When_ItSetsItsVariables(string environment)
    {
        // What a stamp sets on the API: the platform's variables and the secrets, as environment variables, over the
        // shipped appsettings.json and nothing else (a deployed environment has no settings file of its own).
        var configuration = new ConfigurationManager();
        configuration.SetBasePath(HostDirectory());
        configuration.AddJsonFile("appsettings.json", optional: false);
        configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["DATABASE_URL"] = "postgresql://app:secret@db.internal:5432/app",
            ["JWT_SIGNING_KEY"] = "a-stamp-secret-of-at-least-thirty-two-characters",
            ["PLATFORM_ENVIRONMENT"] = environment,
            ["PLATFORM_PUBLIC_URLS"] = """{"dashboard":["https://app.example.com"],"admin":["https://admin.example.com"]}""",
        });
        configuration.AddPlatformSettings();

        ConfigManifestChecks.Assert(ConfigManifestChecks.MissingRequiredSettings(Manifest(), configuration, environment));
    }
}
