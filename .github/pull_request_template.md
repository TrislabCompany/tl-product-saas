## What and why

<!-- What this PR changes, and why. -->

## Checklist

- [ ] `node scripts/precheck.mjs` and `node scripts/affected-tests.mjs` pass locally (`ci / ci` runs the rest; never the whole suite locally)
- [ ] Is the migration backward compatible? The previous revision of the API keeps serving on the migrated database until the new one is ready, or there is no migration
- [ ] The API, `.Contracts` and integration events only gained fields, or the breaking change is a new version
- [ ] The framework pins are a release, or (until the first product is in production, tl-product-ideas D-50) the prerelease of a merged framework pull request, never of an unmerged one (`-pr.` in `TrislabFrameworkVersion` or `@trislabcompany/framework-ui`; docs/packages.md, section 5)
- [ ] `platform.yaml` is unchanged, or the change is described above and stays within the stamp's caps
- [ ] Screenshots of the changed pages are attached, or nothing visible changed
