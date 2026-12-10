---
paths:
  - "clients/**"
---

# Frontend — shared conventions

Applies to **both** `clients/admin` and `clients/dashboard`. Read this for any React work, then read
the app-specific file (`admin.md` / `dashboard.md`) for divergences.

Stack: React 19 · Vite 8 · TypeScript 6 · TanStack Query v5 · React Router 7 · Radix UI · Tailwind v4 ·
class-variance-authority (shadcn-style) · `@microsoft/signalr`. Path alias `@` → `src` (`vite.config.ts`).

## API client (`src/lib/api-client.ts`, `src/api/*`)

- One fetch wrapper: `apiFetch<T>(path, init)`. No axios.
- **Types come from the API's OpenAPI document.** `node scripts/api-contract.mjs` writes `clients/openapi/App.Api.json` and, in each app, `src/api/generated/schema.d.ts` (openapi-typescript) and `src/api/generated/enums.ts` (every string enum's members). Never edit them; run the script after an API change and commit what it writes. `ci / ci` fails when they are out of date (`--check`).
- In `src/api/{feature}.ts`, alias the generated type: `type Schemas = components["schemas"]`, then `export type TenantDto = Schemas["TenantDto"]`. Hand-write a type only where the document lacks it or differs from what the app sends, and say why in a comment (the dashboard's theme, the end of an impersonation). A new or changed `src/api/*.ts` file uses the generated types. What stays hand-written, and why:
  - request bodies (`…Input`) and query parameters: the generated command types make every property required, and the query parameters have no schema;
  - the health result, whose `status` the pages narrow to a union; a field the app narrows otherwise takes the generated type with that field replaced (`Omit<Schemas["TenantStatusDto"], "expiryState"> & { expiryState: TenantExpiryState }`);
  - status unions left open with `(string & {})`, so a value added after this build is shown raw; their members are in `src/api/generated/enums.ts`;
  - the dashboard's theme, which is also the PUT body;
  - never a response type: every endpoint declares its own, and a starter endpoint returns `TypedResults` with a named type, never an anonymous one (the framework checks its own in `OpenApiDocumentTests`).
- The generated types make every property of a record required, as the API writes each one with `null` included (a class DTO with settable properties, such as `UserDto`, has only its `required` ones required; the API still writes them all), and type numbers as `number`, as the API writes them (the document also allows a string, which the API reads).
- Keep `const BASE = "/api/v1/..."` and thin async functions calling `apiFetch` in each `src/api/{feature}.ts`.
- No token: the call goes to its web app's BFF on the same origin with the cookie and `X-CSRF: 1`; the BFF adds the session's token, and the token's tenant wins, so no `tenant` header is sent unless a call sets one. A `401` on a signed-in call ends the session (`session-store.ts`), except an impersonation's, which goes to `/impersonation-ended`.
- Errors: non-OK parses RFC 9457 `application/problem+json` and throws `ApiRequestError(status, message, problem)`. 204/empty → `undefined`.
- **Refresh:** the BFF refreshes the tokens and revokes the session at sign-out; the apps have no refresh of their own.
- Search endpoints: build `URLSearchParams` with **PascalCase** keys (`PageNumber`, `PageSize`, …) to match the API.

## Env (`src/env.ts`) — runtime, not build-time

`loadRuntimeConfig()` fetches `/config.json` once at boot (awaited in `main.tsx` before React mounts); `env` is a getter that throws if read too early. One built image promotes across environments: `docker/docker-entrypoint.sh` writes `config.json` at container start from `docker/config.json.template`, with `PLATFORM_*` and `PUBLIC_*` settings only. The API is always at the relative path `/api` (`env.apiBase` is `""`); nginx, or the Vite dev server with `API_UPSTREAM`, proxies it.

## Data fetching (TanStack Query v5)

- Shared `queryClient` (`src/lib/query-client.ts`): `staleTime: 30_000`, `refetchOnWindowFocus:false`, no retry on 401/403 else `failureCount < 2`.
- **Query keys are inline literal arrays**, hierarchical, params object last: `["users", {pageNumber, searchTerm}]`, `["user", id]`, `["user", id, "roles"]`. No central key factory.
- `useQuery`/`useMutation` live inline in page components. Invalidate in `onSuccess`: `queryClient.invalidateQueries({ queryKey: ["users"] })`. Pagination: `placeholderData: keepPreviousData`.

### ⚠️ The `mutate(arg)` race-safe pattern (golden rule #9)

`useMutation` reads its options at execute time, so values produced at call time (e.g. a fresh
`crypto.randomUUID()` client id) must ride **through `mutate(arg)`** and be read from the `variables`
argument of `onMutate`/`onSuccess`/`onError` — never from component state the callbacks close over,
or two rapid calls collide.

```ts
mutation.mutate({ text, clientId: crypto.randomUUID() });
// onMutate: ({ clientId }) => insert optimistic `temp:${clientId}`
// onSuccess: (real, { clientId }) => swap temp → real
// onError:   (_e, { clientId }) => rollback
```

## Routing (`routes.tsx`, `App.tsx`)

- `createBrowserRouter`, flat config. Pages are **named exports** loaded via a `lazyNamed(importer, name, namespaces)` helper (adapts named → `React.lazy`'s default contract, and loads the route's lazy translation namespaces alongside the chunk). No default exports.
- **Initial bundle**: `vite.config.ts` groups everything the entry statically imports (Rolldown's `$initial` tag) into one `vendor` and one `app` chunk; route pages stay lazy. Keep heavy, post-login-only deps (SignalR, zod forms, cmdk) out of the static graph of `main.tsx` with a dynamic `import()`.
- Nesting: public auth routes → `<ProtectedRoute/>` → `<AppShell/>` → page children. `errorElement: <RouteError/>`.
- Provider tree: `ThemeProvider > QueryClientProvider > AuthProvider > … > RouterProvider` + `sonner` `<Toaster/>`.

## Auth (`src/auth/`)

`session-store.ts` (who is signed in, in memory + pub/sub), `AuthProvider`/`useAuth()`, `ProtectedRoute`; the BFF holds the session.
Login `POST /api/v1/identity/token/issue`: each app's BFF names the app; the page sends no `X-Trislab-App`. **localStorage keys are namespaced per app** (`tl.admin.*` / `tl.dashboard.*`) so both run side-by-side. Permission *source* differs per app — see the app files.

## Design system (Tailwind v4, shadcn-style)

- **`cn()` is at `src/lib/cn.ts`** (`twMerge(clsx(...))`) — not `lib/utils.ts`. `components.json`: `style:new-york`, `baseColor:slate`, `cssVariables:true`, `iconLibrary:lucide`.
- UI primitives in `src/components/ui/` are cva-based: `cva(base, { variants, defaultVariants })` + Radix `Slot`/`asChild` + `cn(buttonVariants({...}))`. Layout primitives in `src/components/list/` (admin) / similar (dashboard), re-exported from `index.ts`.
- **Tailwind v4 is CSS-first — there is NO `tailwind.config`.** Configured via the `@tailwindcss/vite` plugin and one entrypoint `src/styles/globals.css` (imported in `main.tsx`). Tokens: `framework-ui`'s `theme.css` → `styles/starter/theme.css` → the product's `styles/theme.css`, then an `@theme inline { --color-*: var(--…) }` block in `globals.css` exposing them as utilities. `@custom-variant dark (&:is(.dark *))` ([docs/theme.md](../../../docs/theme.md)).
- **No colour outside a `theme.css`.** A new token goes in `styles/starter/theme.css`, derived from a theme variable where it can be, and in `@theme inline`; then use the utility. A colour with transparency is the variable with an opacity: `bg-primary/10`, or `color-mix(in oklab, var(--primary) 10%, transparent)` in CSS or a style. `framework-ui-check-colors src` (in `scripts/test-clients.sh`) fails on a hex value, a colour function or Tailwind's palette; a value that must stay fixed gets `raw-color-allowed: <why>` on its line.

### Design language (both apps differ on purpose)

| | admin (product admin) | dashboard (tenant) |
|---|---|---|
| Neutrals | cool-cast, hue 240, small non-zero chroma | **chroma 0** (untinted — the warm tint was removed) |
| Accent | single fixed chartreuse "signal" (`--accent-signal`) | rose brand + **swappable** `.accent-{rose,indigo,violet,sky,emerald,amber}` |
| Font | Geist / Geist Mono | Figtree (+ saffron secondary) |

So "neutrals must be chroma 0" is a **dashboard** rule. Admin neutrals are intentionally cool — match the file you're editing.

## Realtime (SignalR)

`src/realtime/realtime-context.tsx`: one `HubConnection` to `/api/v1/realtime/hub`. `@microsoft/signalr` is **dynamically imported** (lazy ~37KB) only when an authed session opens the hub. The hub goes through the BFF with the cookie (no `accessTokenFactory`). A `tokenEpoch` (bumped by the store's `subscribe`) forces a reconnect on every change of the session. Consume with `useRealtimeEvent("EventName", handler, deps)` (handler kept in a ref). Pre-register new event names in the provider's event list.

## Translations (i18next)

Every string a user reads goes through `t()`; English and Slovenian ship today. The backend negotiates its own messages from the `Accept-Language` that `apiFetch` sends, so ProblemDetails text is shown as-is (`.agents/rules/localization.md`).

- **One namespace per area**: `src/locales/en-US/{ns}.json`, registered with one line in `src/i18n.ts`. A namespace the app shell renders with (layout, sign-in, banners, notification bell; plus admin's landing dashboard) goes in the eager map (`EAGER_CATALOGS` in admin, `eagerCatalogs` in dashboard) and ships in the main bundle. Every other namespace goes in the lazy map (`LAZY_CATALOGS` / `lazyCatalogs`) as `() => import(...)`, and **every route whose page or components use it lists it** in `lazyNamed(importer, name, ["ns", …])`, which loads it in parallel with the page chunk. A route that forgets a namespace renders guessed labels and logs `[i18n] missing key` in dev. `src/locales/sl-SI/{ns}.json` must have every key of its en-US file. Each sl-SI file is its own lazy chunk (`namespacesFromGlob(import.meta.glob("./locales/sl-SI/*.json"))`), loaded when Slovenian is on screen and a route uses the namespace; at runtime a missing key would render in English, but the tests fail on it. A file holds at most 300 keys: a bigger area is split by page into namespaces of its own (`identity`, `identityRoles`, `identityGroups`).
- **Keys are flat and dotted** inside the file (`"header.title"`, `"create.validation.url"`). Interpolate with `{{name}}`; counts use `_one` / `_other` plus `{{count, number}}` and are called with `{ count }`.
- **In a component**: `const { t } = useTranslation("ns")`. Another namespace through the list form, `useTranslation(["activity", "audits"])` with `t("audits:…")`, or through a second translator when a helper requires one bound to it (`const { t: tCommon } = useTranslation("common")` for `describeUploadError`). Never prefix a key with the namespace the translator is already bound to.
- **Keys are typed.** `src/i18next.d.ts` types every key against the en-US catalogs, so add the key to the JSON first: a key the namespace lacks fails `tsc -b`. A helper that receives the translator takes `TFunction<"ns">`; a key stored in data (nav items, tabs, enum labels) is `ParseKeys<"ns">`, and an enum label goes through a map typed against the enum (`satisfies Record<Status, ParseKeys<"ns">>`) rather than a template key, so a new member without a label stops compiling. Billing and impersonation statuses have their maps in `src/lib/status-keys.ts`, read through `statusKey()`, which returns `undefined` for a status added after the build so the caller can show the raw value; `tests/i18n/status-keys.spec.ts` checks every member of the backend enum (from `src/api/generated/enums.ts`) against those maps and both catalogs. A template key still compiles when the call passes `defaultValue`, but its key is not checked; a few remain.
- **The lint blocks untranslated JSX text** (`i18next/no-literal-string`, `jsx-text-only`, in `src/pages` and `src/components`). Text inside `<code>`/`<kbd>`, glyph-only runs, the product name and the build tag are allowed by pattern in `eslint.config.js`; anything else is moved to a catalog, never silenced with `eslint-disable`. It does not see attribute values (`aria-label`, `placeholder`, `title`), strings outside JSX (`toast.success("…")`, zod messages), or JSX outside those two folders, so those stay a review item.
- **Overrides:** over each namespace, `src/i18n.ts` applies the texts the root product admin changed without a release (the framework's Translations module, `GET /api/v1/translations/overrides?lng=&ns=`), as `admin.<ns>` and `dashboard.<ns>`. The API keeps them in its cache; the browser keeps them and revalidates them with their ETag, so an unchanged set costs a 304. A failed read shows the catalog's own texts. Never drop either cache.
- **Tests:** `tests/i18n/parity.spec.ts` fails on an en-US key sl-SI lacks, a sl-SI key en-US lacks, or different `{{variables}}` between the two. `FrontEndCatalogParityTests` in `Architecture.Tests` checks the first in `ci / ci`. `npm run check:i18n` (`framework-ui-check-i18n`, run by `scripts/test-clients.sh`) also fails on a file over 300 keys and on the eager namespaces over 24 KiB; a new eager namespace is added to its `--eager` list.

## Testing (Playwright, route-mocked)

- `playwright.config.ts`: `testDir: ./tests`, chromium, no real backend. It tests the **built app**: `npm run e2e:serve` builds into `node_modules/.e2e-dist` and serves it with `vite preview` (on `admin_preview`, 20109, and `app_preview`, 20108, of `ports.json`, or `E2E_PORT` so two worktrees can run at once), fresh for every run and never reused. The dev server sent every module unbundled, and with several workers a page took up to 15 s to load. Code behind `import.meta.env.DEV` (the admin's demo sign-in, the route error's detail, the i18n missing-key warning) is therefore off in the tests, as in production; a test checks the production behaviour, never the dev-only one.
- Tests in `tests/{area}/{name}.spec.ts`; helpers in `tests/helpers/`.
- **Session seeding:** `seedAuthedSession(page, TEST_USER)` mocks `GET /bff/session` as signed in and `GET /identity/me` with the user (`mockBffSession(page, false)` for a signed-out start); the admin console's also answers `GET /identity/permissions` with the user's `permissions`. A catch-all `/api/v1/**` route goes before it, or it wins over the session's.
- **Route mocking:** `mockJsonResponse(page, urlGlob, body)` / `mockProblemDetails(...)`. `installShellMocks(page)` stubs every call `AppShell` fires and **aborts** SSE/SignalR. Playwright matches most-recently-registered first → broad shell mocks in `beforeEach`, page-specific mocks after (they win). `installShellMocks` first installs `mockUnmatchedApi`, a route on the browser context that answers any `/api/` call no test mocked with a 404 problem ("No test mock for METHOD path"). A page route always wins over it. A spec without the shell mocks (sign-in, password reset) can call `mockUnmatchedApi(page)` itself; the auth specs don't yet, so their unmocked calls reach the Vite proxy.
- **Shortcuts attached in an effect** (the command palette's Ctrl+K) may miss the first press: press inside `expect(...).toPass()` (`openPalette` in `clients/dashboard/tests/i18n/command-palette.spec.ts`).
- `beforeEach`: `seedAuthedSession(page, TEST_USER)` → `installShellMocks(page)`.

## Add a page/feature (shared steps)

1. API: run `node scripts/api-contract.mjs` after the backend change, then extend `src/api/{feature}.ts` — generated types + `apiFetch` calls.
2. Page: `src/pages/{area}/{name}.tsx`, **named** export. `useQuery` with hierarchical key; `useMutation` invalidating in `onSuccess`, passing per-call data via `mutate(arg)`. Text through `t()` from the area's namespace, with the keys added to `src/locales/en-US/{ns}.json` (see Translations).
3. Route: add `const X = lazyNamed(() => import("@/pages/area/name"), "XPage", ["ns"])` (its lazy translation namespaces) and a child route under `AppShell`.
4. Test: `tests/{area}/{name}.spec.ts` with seed + shell mocks + page mocks.

Then apply the app-specific steps in `admin.md` / `dashboard.md` (forms, permission gating, suspense, etc.).

## The client contract (D-45)

- A feature (`src/pages/<area>`, its `src/api/<area>.ts`, its components) is imported only through what the app mounts: its routes and the components it exports for other places. A feature never imports another feature's internals; shared pieces go to `components/` or `@trislabcompany/framework-ui`.
- A framework module's pages come from a package `@trislabcompany/module-<name>` (`module-identity` in the dashboard since step 38b): import only its index, never a deep path.
- No page reads, stores or sends a token: the BFF holds them (D-46). The app's pages call `apiFetch` with a relative `/api` path; a module package's pages call framework-ui's client (`src/lib/api.ts` in the dashboard).
- Gate by permission (`admin.md`, `dashboard.md`); the server still checks every call.
