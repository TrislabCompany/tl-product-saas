using System.Reflection;
using Trislab.Framework.Testing;
using Xunit;

namespace Architecture.Tests;

/// <summary>
/// The module boundary rules of D-45, from the framework's <c>Trislab.Framework.Testing</c>, on every module the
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
}
