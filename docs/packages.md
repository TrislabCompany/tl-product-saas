# Packages

How this repository uses the packages of `tl-framework`. The framework's own page, [docs/packages.md in tl-framework](https://github.com/TrislabCompany/tl-framework/blob/main/docs/packages.md), says how they are packed and versioned.

## 1. What is used

| Kind | Packages | Where |
| --- | --- | --- |
| NuGet, building blocks | `Trislab.Framework.*` (Core, Shared, Web, Persistence, Tenancy, Eventing, Storage, …) | `src/Host/*`, `src/Samples/*` |
| NuGet, modules | `Trislab.Modules.<Name>` and `Trislab.Modules.<Name>.Contracts` for Identity, Multitenancy, Auditing, Files, SubscriptionsUsage, Notifications and Webhooks | `src/Host/App.Api`, `src/Host/App.DbMigrator`, the samples |
| NuGet, tests | `Trislab.Framework.Testing` (the settings manifest and its checks, [configuration.md](configuration.md#7-the-settings-manifest)) | `src/Tests/Integration.Tests` only |
| npm | `@trislabcompany/framework-ui` (i18n, the language switch, formatting by language, the Turnstile widget) | `clients/admin`, `clients/dashboard` |

A project reference to a framework module is a package reference here, so the host and the samples use the framework as a product does. Migrations ship inside each module's package, and the migrator finds them there.

### The UI prototype tool

`@trislabcompany/framework-ui-prototype` shows a product's pages before its backend exists. It is not a dependency of the starter. A product creates `clients/dashboard-prototype`, on the port `app_prototype` of [`ports.json`](local-ports.md), from its root, with the version the dashboard has `framework-ui` at:

```sh
NPM_CONFIG_USERCONFIG="$PWD/clients/dashboard/.npmrc" \
  npx --package @trislabcompany/framework-ui-prototype@<version> framework-ui-prototype-create
```

The root has no `.npmrc`, so the variable lends `npx` the dashboard's, which names the registry and reads the token of [section 3](#3-the-feed-and-the-token). How to build and delete a prototype: [the package's README](https://github.com/TrislabCompany/tl-framework/blob/main/packages/framework-ui-prototype/README.md).

## 2. One version

`src/Directory.Packages.props` sets one property and every `Trislab.*` package uses it:

```xml
<TrislabFrameworkVersion>X.Y.Z</TrislabFrameworkVersion>
```

The npm package is pinned to the same version in each client's `package.json` (`"@trislabcompany/framework-ui": "X.Y.Z"`, no range) and in its lockfile. In this template Renovate raises all of them in one pull request per framework release; in a product only the template update does ([upgrading/README.md](upgrading/README.md#the-framework-version)).

## 3. The feed and the token

GitHub Packages asks for a token even for a package that is readable by the organization:

- `nuget.config` names the feed `https://nuget.pkg.github.com/TrislabCompany/index.json` beside nuget.org, maps `Trislab.*` to it, and reads the password from `PACKAGES_TOKEN`;
- each client's `.npmrc` sends `@trislabcompany` to `https://npm.pkg.github.com`, with the token from `PACKAGES_TOKEN`;
- **CI** and the **images** use the organisation secret `PACKAGES_READ_TOKEN`, or the workflow's token without it: `ci.yml` and `deploy.yml` pass it as `packages-token`, the reusable workflow sets `PACKAGES_TOKEN` for the test command and gives every image build the BuildKit secret `packages` (the Dockerfiles read it with `--mount=type=secret,id=packages`, so it is in no layer);
- **a developer** sets `PACKAGES_TOKEN` to a personal token with `read:packages`; **Renovate** has its own.

The packages are owned by `tl-framework`. The organisation gives this repository, and every repository created from it, the secret `PACKAGES_READ_TOKEN`. Without it, the workflow's token reads a package only when the package lists the repository under "Manage Actions access" with the role Read.

## 4. Debugging into the framework

Each package embeds its PDB and links its sources to the commit (Source Link), so you can step into framework code. To try a framework change on your machine only, pack it in `tl-framework` (`dotnet pack src/App.slnx -c Release -o <folder>`) and add `<folder>` as a package source in a local `nuget.config`; never commit that. A change that this repository's pull request needs uses the framework pull request's prerelease instead (section 5).

## 5. A pull request that needs a framework change

Every `tl-framework` pull request that changes a package publishes a prerelease of all of them: the next MINOR after the newest release, then the pull request and the run, such as `0.7.0-pr.56.1` ([the framework's packages page](https://github.com/TrislabCompany/tl-framework/blob/main/docs/packages.md#3-using-the-packages-in-a-product), item 5). The framework's Renovate preset skips `-pr.` versions, so nothing here takes one by itself. When this repository needs the change, its pull request opens at the same time as the framework's:

1. **Pin the prerelease** that the framework run's summary names: `TrislabFrameworkVersion` in `src/Directory.Packages.props`, and in each client `npm install @trislabcompany/framework-ui@<version> --save-exact`, which updates the lockfile.
2. **Say `Depends on TrislabCompany/tl-framework#<number>`** in the description. Each push to the framework pull request publishes a new run: pin the newest.
3. **Prefer the release when merging.** Once the framework pull request is merged and released, set both pins to the release in the same pull request and push. Until the first product built on this starter goes to production, the pull request may merge while it pins the prerelease of a framework pull request that is already merged; a release with the change, when one exists, is still preferred. A prerelease of a framework pull request that is not merged never merges here. The PR template's checklist asks for it.
