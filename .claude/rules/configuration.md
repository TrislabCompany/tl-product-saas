---
paths:
  - "src/Host/**"
  - "src/**/appsettings*.json"
  - ".env.example"
  - "docker-compose*.yml"
  - "clients/*/docker/**"
---

# Configuration and secrets

How a setting or a secret is added, named, defaulted and checked here (D-47). The table of every setting is [docs/configuration.md](../../docs/configuration.md); the options pattern is in `architecture.md`, "Configuration & options".

## Add a setting or a secret

1. **Read it as options.** Code reads an options class; only `src/Host/App.Api/Platform/PlatformConfiguration.cs` reads the platform's names (`DATABASE_URL`, `JWT_SIGNING_KEY`, …) and maps them (`AGENTS.md`, "Platform contract").
2. **Validate at start, in every environment.** `.ValidateDataAnnotations().ValidateOnStart()`; a missing required value stops the app and names the key. The packages do it in every environment, so the host has no checks of its own in `Program.cs`. A host registers only the options it uses: the migrator calls `AddTrislabPlatform(o => o.EnableFrontendOrigins = false)` and needs no front-end origin. It still passes a placeholder signing key, because the Identity module's `JwtOptions` is validated and the migrator never mints a token.
3. **Default once.** A safe default goes in `appsettings.json`; environments differ only through environment variables from the stamp. `appsettings.Development.json` holds local values only. There is no file for another environment: a deployed environment is `appsettings.json` plus the stamp's variables (`ShippedConfigurationTests`, `ConfigManifestTests`). A required value (no default) or a secret has no value in `appsettings.json`.
4. **Name it.** Platform settings are `UPPER_SNAKE`; product settings are `Section__Key` (`StaffArea__Enabled`). Use the same name as the webapp starter for the same thing (step 38c unifies `SEED_DEMO`).
5. **Secrets** are never in a committed file except local Development values marked as such. In Azure the stamp names them and the app reads them as Key Vault references through its managed identity.
6. **Front ends** get settings at container start from `/config.json`, which holds only `PLATFORM_*` and `PUBLIC_*` keys; never put the API's address or a secret there.
7. **Manifest and docs.** Add the setting to `src/Host/App.Api/config-manifest.json` (key, env variable, type, default, required, secret, `setBy`, environments (`local`, `dev`, `test`, `prod`, as the platform names them); `external` for a key no options class reads), to `.env.example` and the AppHost when it has a local value, and to the platform tables of `docs/configuration.md` when the stamp sets it. Every setting needs a one-line `description`. The table of the API's settings in `docs/configuration.md` (section 7) is generated from the manifest: never edit it by hand; edit the manifest and run the tests with `UPDATE_CONFIG_DOCS=1` to rewrite it. `ConfigManifestTests` fails when the table differs from the manifest, a setting has no description, an options property has no entry, an entry has no property, an option is not validated at start, a required setting has no value in a stamp's environment, or `appsettings.json` holds a secret, a required value or a non-default value. Order: manifest, options, validation, stamp.
