# template-saas v0.2.0

The starter on `tl-framework` `0.21.0`, with `init-repo-setup` in place of `init-product`, the scripts that run the affected tests, the precheck and the ports, and the Parties and InvoiceDocuments modules registered.

## Breaking

Yes. The skill `init-product` is renamed `init-repo-setup`, its script `scripts/init-product.ps1` is renamed `scripts/init-repo-setup.ps1`, the script `add-module` and the module data-model rule (ADR-032) are new, and the framework moved from `0.2.0` to `0.21.0` (several minor versions, with a changed way of registering modules).

## Requires

- `app-workflows >= v0.7.0` in `.github/workflows/`.
- The framework packages `0.21.0` on GitHub Packages, read by the same `PACKAGES_READ_TOKEN` as before.
- .NET 11.0.1.
- A block of local ports for the repository: `ports.json` (step 38h, [docs/local-ports.md](../local-ports.md)).

## Changes by ownership

### platform

- `.github/workflows/`: callers moved to `app-workflows/v0.7.0`; the daily template update pull request (#18); the daily audit (#16, #60).
- `scripts/update-from-template.mjs` and its test (#17), `docs/upgrading/README.md`, `.agents/skills/update-from-template/`.

### shared

- `scripts/`: the affected tests (#15), the precheck of this repository (#86), the port check `ports.mjs` and `ports.json` (#7, #87), `add-module.mjs` with the boundary tests (#77), `api-contract.mjs`, `test-clients.sh`.
- `AGENTS.md`, `.claude/rules/` and the agent skills: the ADR-033 work rules, worktrees named for their work and removed once merged (#62, #76), reading narrowly (#39), the data model of each product module (ADR-032, #82).
- `src/Host/`: the framework moved to `0.21.0` (#72, #75 and earlier), .NET 11.0.1 (#85), the Parties module (#78), the InvoiceDocuments module with its Slovenian pack, demo data and an invoicing page (#79), usage limits pages and a sample meter (#61), the settings manifest (ADR-016, #50, #59), the dashboard and the admin console as their own backends-for-frontend, which hold no token (#45, #46), the API keys page (#47), impersonation through the BFFs (#51), the admin console's lock, invite and permission list (#49).
- `clients/`: React apps on `@trislabcompany/framework-ui` with the generated API types (#28, #30, #32), end-to-end tests against the built app (#53), paged lists read through the cap warning (#73, #74).
- `docker-compose.yml`, the Dockerfiles: shared Postgres and a port block per product (#7), chiseled images in globalisation-invariant mode (#65), a faster restore layer and named AppHost containers (#64).

### product

Shown as suggestions only: `README.md`, `platform.yaml`, `.trivyignore` (accepts the base-image CVE-2026-136270 until 2026-12-23, #81), `.env.example`, `clients/*/package.json` and lockfiles, `src/Samples/`.

### template-only

`template-manifest.yaml`, `scripts/init-repo-setup.ps1` with `scripts/init/` (the README and agent-guide templates it fills in), the skills `init-repo-setup` and `release-template`, `docs/template-releases.md`, `.github/workflows/template-release.yml`.

## Upgrade steps

1. Move the callers in `.github/workflows/` to `app-workflows/v0.7.0`.
2. Run `update-from-template` (`node scripts/update-from-template.mjs`): it brings the `platform` and `shared` paths of this release and lists the `product` ones as suggestions.
3. Raise `TrislabFrameworkVersion` in `src/Directory.Packages.props` to `0.21.0` and read the framework's release notes between your version and `0.21.0`.
4. Add `ports.json` for the repository's block of ports (`python scripts/product.py ports --add <id>` in `tl-product-ideas`), then run `node scripts/ports.mjs`.
5. Run `node scripts/precheck.mjs`, then the tests.
