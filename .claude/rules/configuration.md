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
2. **Validate at start, in every environment.** `.ValidateDataAnnotations().ValidateOnStart()`; a missing required value stops the app and names the key. Today the host's own checks (`DATABASE_URL`, `JWT_SIGNING_KEY`) run only in `Production`, and the migrator passes a placeholder signing key; step 38c makes validation run everywhere and lets each host register only the options it uses.
3. **Default once.** A safe default goes in `appsettings.json`; environments differ only through environment variables from the stamp. `appsettings.Development.json` holds local values only. `appsettings.Production.json` repeats defaults today (and its token lifetime differs); step 38c removes it.
4. **Name it.** Platform settings are `UPPER_SNAKE`; product settings are `Section__Key` (`StaffArea__Enabled`). Use the same name as the webapp starter for the same thing (step 38c unifies `SEED_DEMO`).
5. **Secrets** are never in a committed file except local Development values marked as such. In Azure the stamp names them and the app reads them as Key Vault references through its managed identity.
6. **Front ends** get settings at container start from `/config.json`, which holds only `PLATFORM_*` and `PUBLIC_*` keys; never put the API's address or a secret there.
7. **Docs.** Add the setting to `docs/configuration.md`, `.env.example` and the AppHost when it has a local value. From step 38c a settings manifest replaces the hand-written table and is checked against the options and against the stamp.
