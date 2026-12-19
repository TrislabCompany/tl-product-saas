# template-saas v0.2.1

The template is now released by release-please instead of the `template-release` workflow. This changes how the template is released, not what a product contains. Nothing a product has to do by hand.

## Breaking

No.

## Requires

Nothing new.

## Changes by ownership

### shared

- **`AGENTS.md`** (#100): the release rule names release-please and conventional titles, and the `release-template` skill is gone.

### template-only

- **`.github/workflows/release-please.yml`**, **`release-please-config.json`**, **`.release-please-manifest.json`**, **`version.txt`**, **`CHANGELOG.md`** (#100): the template's release. A product never receives them.
- **`.markdownlint-cli2.jsonc`** (#102): the lint config of the template; it ignores the generated `CHANGELOG.md`.
- **`.github/workflows/template-release.yml`** and **`.agents/skills/release-template/`** (#100): removed.
