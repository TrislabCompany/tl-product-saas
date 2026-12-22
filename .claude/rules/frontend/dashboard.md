---
paths:
  - "clients/dashboard/**"
---

# Frontend — dashboard app (`clients/dashboard`)

Tenant-facing application. Read `frontend/shared.md` first; this file is only the divergences.

- **Port** `app_dev` of `ports.json` (dev server; the e2e tests serve the build on `app_preview`) · dev proxy target: the dashboard's web app (`WEB_UPSTREAM`, else `http://localhost:20104`) for `/api` (with `ws: true` for the SignalR hub), `/bff`, `/storage` and, when `WEB_UPSTREAM` is set, `/config.json` · localStorage prefix `tl.dashboard.*` (no token in it).
- **No token in the browser:** the web app's BFF keeps the session and names the app (`X-Trislab-App: dashboard`). `src/auth/session-store.ts` holds who is signed in, in memory; `AuthProvider` reads `GET /bff/session`, then `/identity/me` and `/identity/permissions`. Sign-out is `signOut()` from framework-ui (`POST /bff/logout`). SSO: `ssoLoginUrl(provider)` for each of `env.ssoProviders`, and `pendingSso` for the code or the tenant after it.
- **Env** (`src/env.ts`): `{ apiBase, defaultTenant, demoMode, ssoProviders, … }`.

## No RHF/zod — hand-rolled forms

The dashboard does **not** depend on react-hook-form or zod. Use controlled inputs + local state. Don't add those deps to match admin.

## Permissions — fetched, not in the JWT

The permissions are never in a token. framework-ui's `SessionProvider` (`App.tsx`, with the client of `src/lib/api.ts`) reads the effective list from `GET /api/v1/identity/permissions` together with `/identity/me`, and `AuthProvider` builds `useAuth()` on it, before it shows the user as signed in, so `permissionsHydrated` is always true for a signed-in user (re-fetched on every sign-in, tenant choice or switch; `refreshPermissions()` for role changes). Nav items are gated via `perm`/`anyPerm` in `src/components/layout/nav-data.ts`, and every route behind a permission takes the same gate: `guarded(navGate("/path"), <Page />)` in `src/routes.tsx` wraps it in `RouteGuard` (`src/auth/route-guard.tsx`), which shows a quiet status while `!permissionsHydrated` and the 403 view (`ForbiddenView`) without the permission. A page opens exactly when its menu item shows; `navGate` throws for a path without a menu item. `ProtectedRoute` stays auth-only. Playwright: a spec that opens a gated page mocks `GET /identity/permissions` with its grants (`tests/layout/route-guards.spec.ts`).

A query that mounts outside its own nav-gated page (topbar badges, overview cards) must set `enabled: permissionsHydrated && user.permissions.includes(<the endpoint's RequirePermission>)` and hide or replace its UI without it; otherwise every poll is a 403 the API logs as an error. `refetch()` ignores `enabled`, so gate manual refetches too. Playwright: `installShellMocks` grants `SHELL_PERMISSIONS` (the Basic-role grants these queries need); specs testing the missing-permission path re-mock `/identity/permissions`.

## Routing & realtime/SSE

- Every route element is wrapped in `withSuspense(node)` (per-route skeleton fallback). A page behind a permission is wrapped in `guarded(navGate("/path"), <Page />)` (`routes.tsx`), which uses the gate of its menu item in `components/layout/nav-data.ts`, so the menu and the route never disagree.
- `RealtimeProvider` **and** `SseProvider` are mounted inside `AppShell` (authenticated routes only), under a `CommandPaletteProvider` (cmdk).
- SignalR provider pre-wires ~11 chat/notification events.
- **SSE** (`src/sse/`, dashboard-only): two-step token — `POST /api/v1/sse/token`, then `GET /api/v1/sse/stream?token=<guid>` consumed via fetch streaming (`parseSseStream` async generator; EventSource can't send auth headers). **Two split contexts:** `useSseStatus()` (stable, for status dots) vs `useSseEvents()` (mutates per event) to avoid cascading re-renders; `useSse()` is the composite.

## The identity pages (module-identity)

Users, a user, roles, groups, the tenant's sessions, the sign-in policy, the account's security and the invitation link are `@trislabcompany/module-identity`'s pages, not the dashboard's. `App.tsx` puts `IdentityProvider` inside `SessionProvider` and `AuthProvider`, with the same `apiClient` and the app's query cache; `routes.tsx` mounts each with `identityPage(id)` (the page and its texts load together): `/identity/users`, `/identity/roles`, `/identity/groups`, `/identity/sessions` and `/identity/sign-in-policy` behind the gates of their menu items, the security page as the `settings/security` tab, and `/accept-invitation` public. `/system/sessions`, `/identity/security` and `/identity/audits` redirect to where the dashboard has them. The audit log stays the dashboard's own (`pages/audits.tsx`): it covers every module. The package's texts are its own namespaces (`identityTranslations` in `i18n.ts`), and its classes come from its `tailwind.css` (`styles/globals.css`). Change a page in tl-framework, not here; a product overrides its texts as its own.

## API keys (service accounts)

`pages/settings/api-keys.tsx` with `api/service-accounts.ts`: the tenant's service accounts, the machines that call the API, each with roles and API keys. The tab and the route are gated on `ServiceAccounts.View` (`API_KEYS_GATE` in `nav-data.ts`); creating, deleting and the keys need `ServiceAccounts.Manage`, and giving roles also `Users.ManageRoles`. A new key's secret is shown once in a dialog and kept nowhere else: no state outside it, no storage. A machine exchanges its key at `POST /api/v1/identity/token/key` for a short access token.

## Impersonation

`AuthProvider` derives `ImpersonationInfo` from `impersonation` of `GET /identity/me` and exposes `stopImpersonation` (`POST /impersonation/end`, which the BFF answers with `{restored}`: false ends the session, as for a product admin handed over from the admin console). An impersonation reaches the dashboard through the BFF's redeem route (`.claude/rules/security.md`); the page never reads a token. The request to look in on a user's page is module-identity's.

Impersonation only reads and needs the user's approval: the framework refuses every write of an impersonation token except ending it (403 `Identity.ImpersonationReadOnly`), and the banner says so. `AccessRequestsNotice` (`components/layout/`, under the top bar) shows every request to impersonate the signed-in user (`GET /identity/impersonation/requests/mine`, `Impersonation.Respond`, a Basic grant): approve, deny, or take an approval back, which also ends the impersonation it started. It is hidden while impersonating.

## Performance

- `@tanstack/react-virtual` for long lists — use it for any large collection (chat history, big tables).
- `cmdk` powers the command palette.

## Theme

The Trislab theme of `framework-ui` (dark slate, the orange accent, Inter), with the starter's additions in `src/styles/starter/theme.css` and the product's look in `src/styles/theme.css` ([docs/theme.md](../../../docs/theme.md)). A user may swap the accent: `.accent-{rose,indigo,violet,sky,emerald,amber,custom}` on `<html>` sets the `--brand-*` stops, which replace `--primary` below `<body>`; "Default" is the theme's own colour (`--theme-primary`). Saffron is the warm second accent. No colour anywhere else.

## Add-a-page deltas (on top of shared steps)

- Hand-roll forms (no RHF/zod).
- Wrap the route element in `withSuspense(<X/>)`; if the page needs a permission, give its menu item the gate in `nav-data.ts` and wrap the route in `guarded(navGate("/path"), <X/>)`.
- **A page of a module** (Catalog, Tickets, a product's own) is not added to `routes.tsx`, `nav-data.ts` or `i18n.ts`: its menu item or section, its route (`gate` names the menu item's `to`), the menu texts in both languages and the catalogs of its page go in `src/modules/<module>/module.ts` (copy `catalog/module.ts`), and `python3 scripts/generate-modules.py` collects them into `modules.g.ts`. Two modules built in parallel then edit no common file ([docs/modules.md](../../../docs/modules.md)).
- If it consumes pushes: `useRealtimeEvent("EventName", handler)` (register the name in `realtime-context.tsx`) or `useSseEvents()` for SSE.
- Use `react-virtual` for long lists; keep neutrals chroma 0.
