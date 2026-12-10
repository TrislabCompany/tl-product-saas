---
paths:
  - "src/Modules/*/Modules.*/Localization/**"  # a product's own modules
  - "src/Samples/*/Modules.*/Localization/**"
  - "**/Localization/*/*.json"
  - "clients/*/src/i18n.ts"
---
# Localization (i18n)

The building block comes from the framework's packages; its source is in `tl-framework`, which has the same rule (`.claude/rules/localization.md`). When a framework version changes the behaviour, update this rule in the pull request that takes the version.

tl-framework `src/BuildingBlocks/Core/Localization/` + per-module `Localization/` folders. Read before adding any user-facing message (exception, validation, API error). **The client's culture decides which words the client reads; it never decides how the API formats numbers or dates.**

## Culture negotiation (already wired — don't re-add)

`AddTrislabLocalization()` / `UseTrislabLocalization()` (tl-framework `src/BuildingBlocks/Web/Localization/`) negotiate the request **UI** culture in this order: `?culture=` query → the user's chosen language (`UserLocaleRequestCultureProvider`, through `IUserLocaleSource`: the cached user info, never the token) → `Accept-Language` → the product's default language. Every response carries `Content-Language`. The product's languages are **one setting**, `LocalizationOptions:Languages` (specific tags, en-US always among them) with `LocalizationOptions:DefaultCulture`, checked at start (`TrislabLocalizationOptions.Validated`) and injected as the singleton `ProductLanguages`; it defaults to the framework's own languages, `SupportedCultures.Tags`. Check a tag against `ProductLanguages`, never against `SupportedCultures.Tags`. The culture is set before endpoints and the exception handler run, so any `IStringLocalizer` resolved downstream picks up the request culture automatically.

**`CultureInfo.CurrentUICulture` only — `CurrentCulture` stays invariant.** An API that emits JSON must not shift `ToString()`, `Parse()` or interpolation per request; both React apps format at the presentation layer. `RequestLocalizationMiddleware` assigns both cultures unconditionally, so the culture half is pinned rather than left alone: `DefaultRequestCulture` carries `(InvariantCulture, configured default)` and `SupportedCultures` is `null` so the middleware skips culture filtering. Do **not** "fix" this by adding `AddSupportedCultures(...)`; `Formatting_culture_stays_invariant_while_ui_culture_negotiates` fails if you do.

`SupportedCultures.Tags` is **specific tags only**, no neutrals. A request asking for a bare `sl`, or for an unsupported variant like `en-GB`, resolves to the configured default rather than being served a language it was not translated into. The React apps canonicalize variants onto supported tags (`CANON` in `clients/*/src/i18n.ts`) before calling the API, so app traffic is unaffected; a hand-rolled client sending bare `sl` gets the default. A product offers a language by listing it in `LocalizationOptions:Languages` (en-US always among them), adding a `Localization/{tag}/<Marker>.json` per catalog of its own modules and the samples, and its JSON catalogs to both apps; the framework's own catalogs ship en-US and sl-SI.

**Hosts run globalization-invariant.** The chiseled image has no ICU, so hosts under `src/Host` set `InvariantGlobalization` and `PredefinedCulturesOnly=false` (needed for tags such as `en-US` in `LocalizationOptions:Languages`); server-side culture-sensitive sorting and formatting is invariant. See `docker.md` for the `-chiseled-extra` alternative.

## Catalogs — hybrid, one marker per catalog

- **Core (`SharedResources`)** — generic / cross-cutting messages: ProblemDetails titles (`Error.*`), cross-module errors (`Error.TenantContextRequired`, `Error.NoCurrentUser`, …), and shared validation (`Validation.*`).
- **Per module (`<Module>Resources`)** — domain-specific messages owned by the module: `Localization/<Module>Resources.cs` (marker `public sealed class <Module>Resources;`) + `Localization/en-US/<Module>Resources.json` + `Localization/sl-SI/<Module>Resources.json`, which must have every key. The samples' catalogs live in `src/Samples/<Name>/Modules.<Name>/Localization/`.

A catalog file is a flat JSON object of key and text. `src/Directory.Build.props` embeds every `Localization/{culture}/*.json` as `i18n/{culture}/{file}`, the name the framework's localizer reads; it finds a catalog by its marker's **short name**, so the file name equals the marker's class name. Each file is read once and kept in memory. Folders are **specific** cultures (`sl-SI`, never a neutral `sl`); en-US is the ultimate fallback. A file holds at most 300 keys. Over the files, the root product admin's overrides (the framework's Translations module) apply under the catalog's name as namespace (`CatalogResources`); they are cached in HybridCache (tl-framework `.claude/rules/localization.md`).

Key naming: `Error.<Module>.<Case>` for domain messages (`Catalog.ProductNotFound`), `Error.<CrossCutting>` / `Validation.<Case>` for Core. PascalCase. Placeholders are `{0}`, `{1}` (`string.Format` via the localizer) — **not** the frontend's `{{name}}`.

**Placeholder arguments must be culture-insensitive.** The localizer's indexer calls `string.Format` under `CurrentCulture`, which is invariant (above). Pass `int`/`long`/`string`/enum — never a `double`, `decimal`, `DateTime` or `TimeSpan.TotalX`, which would render with an invariant separator instead of the reader's. Where a count is conceptually whole, expose it as an `int` at the source rather than converting at the call site (see `GetAuditsQueryHandler.MaxWindowDays` next to `MaxWindow`). Money and dates belong in structured response fields formatted by the client, not interpolated into a message.

## Exceptions — localize at the boundary, log stays English

Throw with the **English message** as `Exception.Message` (used for logs and fallback) and attach the resource key with `.Localized(...)` on any `CustomException` subclass. **Never** pre-localize the message at the throw site.

```csharp
// domain message -> module catalog (the marker type names the catalog)
throw new NotFoundException($"Product {id} not found.")
    .Localized<CatalogResources>("Catalog.ProductNotFound", id);

// cross-cutting message -> Core catalog (no type argument = SharedResources)
throw new UnauthorizedException("Tenant context is required.")
    .Localized("Error.TenantContextRequired");
```

`.Localized` returns the same instance, so `throw` keeps the subclass and its status code. Its arguments are `params object[]`: pass a list as one string (`string.Join(", ", ids)`), because a `string[]` argument binds as the whole argument array and only its first item reaches `{0}`; never pass a `null` array. `MessageKey`, `MessageArgs` and `ResourceSource` have private setters: `.Localized` is the only way to set them. The BCL wrappers (`LocalizedKeyNotFoundException`, `LocalizedUnauthorizedAccessException`) do not derive from `CustomException` and keep the `{ MessageKey = …, ResourceSource = … }` initializer.

`GlobalExceptionHandler` resolves `Title` (by status) and `Detail` (via `MessageKey` + `ResourceSource`) under the request culture, and falls back to `Exception.Message` when the key is missing (`ResourceNotFound`) or malformed (`FormatException`). Migration is therefore incremental: an un-migrated `throw new NotFoundException("...")` still renders its English literal.

**Do NOT** set `ProblemDetails` from a localized string in logs — the handler logs `Exception.Message` (English) and the type name, never the translated body.

## Validators — inject the localizer, defer resolution

```csharp
public sealed class XCommandValidator : AbstractValidator<XCommand>
{
    public XCommandValidator(IStringLocalizer<SharedResources> localizer)
    {
        RuleFor(x => x.Name)
            .NotEmpty().WithMessage(_ => localizer["Validation.NameRequired"]);
    }
}
```

Always the `.WithMessage(_ => localizer["Key"])` lambda (resolution is deferred to `Validate()`, under the request culture) — never `.WithMessage(localizer["Key"])`. **Catalog choice:** inject `IStringLocalizer<SharedResources>` for genuinely shared/generic validation (`Validation.*` already in Core, reuse them), or `IStringLocalizer<<Module>Resources>` for module-specific validation messages kept in the module's own catalog. DI provides the localizer automatically (`AddValidatorsFromAssembly` + `AddTrislabLocalization` + the module's own `AddLocalization`); nested validators (`Include(new PagedQueryValidator<T>(localizer))`) receive it from the parent.

## Known behaviour (documented, not bugs)

- **A language switch reaches the API at once.** The culture provider reads the user's language from the cached user info (`UserInfoService`, HybridCache per user and tenant), not the token; saving the profile clears that cache, so the next request is in the new language. No new token is needed.
- **Impersonation carries the product admin's language, not the target's.** `IUserLocaleSource` returns nothing for an impersonated request, and `/identity/me` no language, so the product admin keeps reading in their own language, and the cross-app handoff URL carries `locale` because the dashboard is normally on a different origin and cannot read admin's `tl.admin.lng`. During impersonation the switcher is client-side only — it must not PUT onto the impersonated user's profile.
- **SignalR does not carry the app locale.** The hub client builds its own requests instead of going through `apiFetch`, so `Accept-Language` on the negotiate is the browser's. Applies to every session. `handoff-locale.spec.ts` names the exception explicitly so any *other* channel that stops carrying the locale fails the test.

## Tests (required with every catalog change)

- **Parity** — add every new key to the neutral (English) catalog **and** to `sl-SI`: every text ships in both languages, and the build fails on a key `sl-SI` lacks (`Every_Neutral_Key_Has_A_Translation_In_Every_Supported_Language`). It also fails on a `sl-SI` key the neutral catalog does not have (an orphan, usually a renamed or deleted key) and on a `sl-SI` value whose `{n}` placeholders differ from the English one. At run time a missing key would still fall back to English. Applies to Core and every `<Module>Resources`. Per-catalog tests live in each module's test project; `CatalogParityTests` in `Architecture.Tests` enumerates every module catalog generically, so a **new** module catalog is covered without adding a test.
- **Code → catalog guard** — `LocalizedKeyReferenceTests` (`Architecture.Tests`) scans `src/Host` and `src/Samples` for every literal key passed to `.Localized<T>(…)`, `.Localized(…)`, a wrapper's `MessageKey = "…"` and `localizer["…"]`, and fails when the key is missing from the neutral catalog it targets or when the entry's `{n}` placeholders need more arguments than the call passes. This is what catches a typo or the wrong catalog, which would otherwise fall back to English (or show the raw key) silently. It resolves a `…localizer` / `…Localizer` name through the file's `IStringLocalizer<T>` declaration, so a localizer of unknown type fails too; a localizer field named otherwise is not scanned. Only string-literal keys are checked: a `.Localized(...)` call whose key is a variable fails until the site is listed in `NonLiteralKeySites`, and an indexer with a variable key (`localizer[titleKey]`) is skipped entirely, so keep those lookups few and covered by a test of their own.
- Build validators/handlers with a real localizer from the embedded catalog via `SharedResourcesLocalizerFactory.Create()` (test-project `Support/` helper), not a stub.

## Emails / background handlers

Integration-event handlers run without an HTTP request, so there is no negotiated culture. Localizing outbound emails needs the recipient's stored locale propagated to the handler — **not yet implemented** (tracked for a future PR); email bodies stay English for now.
