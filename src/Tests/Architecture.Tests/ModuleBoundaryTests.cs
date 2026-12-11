using System.Reflection;
using Trislab.Framework.Testing;
using Xunit;

namespace Architecture.Tests;

/// <summary>
/// The module boundary rules for module boundaries, from the framework's <c>Trislab.Framework.Testing</c>, on every module the
/// host references: the framework's, the samples and the product's own (src/Modules, docs/modules.md). A module
/// owns the schema in the <c>Schema</c> constant of its DbContext, and uses another module only through that
/// module's <c>.Contracts</c>. This project references the host, so every module's runtime assembly is in its output.
/// A module outside the prefix <c>Trislab.Modules.</c> passes its prefix to both calls.
/// </summary>
public sealed class ModuleBoundaryTests
{
    private static readonly IReadOnlyList<Assembly> Modules = ModuleBoundaryChecks.DiscoverModules(
        minimumCount: 3); // Identity, Multitenancy and Auditing are always kept; raise it if a product only grows

    [Fact]
    public void Modules_Use_Other_Modules_Only_Through_Their_Contracts() =>
        ModuleBoundaryChecks.AssertModulesUseOnlyContracts(Modules);

    [Fact]
    public void No_Module_Queries_Another_Modules_Schema() =>
        ModuleBoundaryChecks.AssertModulesDoNotQueryOtherSchemas(Modules);

    // Every module of this solution has a data-model.md next to its two projects. The framework's modules
    // reach the host as packages and are the framework's to document, so only the modules whose projects are in
    // this repository are checked. A product has no allow-list: a module gets its file before it is built
    // (the add-module skill).
    [Fact]
    public void Every_Module_Has_A_Data_Model()
    {
        foreach (string folder in new[] { "Modules", "Samples" })
        {
            string root = Path.Combine(ModuleArchitectureTestsFixture.SolutionRoot, "src", folder);
            if (!Directory.Exists(root))
            {
                continue; // a product that keeps no sample has no src/Samples, one without modules of its own no src/Modules
            }

            var names = Directory.GetFiles(root, "Modules.*.csproj", SearchOption.AllDirectories)
                .Select(Path.GetFileNameWithoutExtension)
                .Where(n => !n!.EndsWith(".Contracts", StringComparison.Ordinal))
                .Select(n => "Trislab." + n)
                .ToHashSet(StringComparer.Ordinal);

            ModuleDataModelChecks.AssertModulesHaveDataModel(
                Modules.Where(a => names.Contains(a.GetName().Name ?? string.Empty)), root);
        }
    }
}
