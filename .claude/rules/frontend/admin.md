---
paths:
  - "clients/admin/**"
---

# Frontend — admin app (`clients/admin`)

Product admin/SuperAdmin-facing console. Read `frontend/shared.md` first; this file is only the divergences.

- **Port** `admin_dev` of `ports.json` (dev server; the e2e tests serve the build on `admin_preview`) · dev proxy target: the console's web app (`WEB_UPSTREAM`, else `http://localhost:20105`) for `/api`, `/bff`, `/storage` and, when `WEB_UPSTREAM` is set, `/config.json` · localStorage prefix `tl.admin.*` (no token in it).
- **No token in the browser (D-46):** the web app's BFF keeps the session and names the app (`X-Trislab-App: admin`). `src/auth/session-store.ts` holds who is signed in, in memory; `AuthProvider` reads `GET /bff/session`, then `/identity/me` and `/identity/permissions`, and signs out (`POST /bff/logout`) a session that isn't root's. SSO: `ssoLoginUrl(provider)` for each of `env.ssoProviders`, and `ssoCodePending` for the code after it. Looking into a customer's tenant sets the `tenant` header per call; the BFF passes it on.
- **Env** (`src/env.ts`): `{ apiBase, defaultTenant, dashboardUrl, ssoProviders, … }`. `dashboardUrl` is no longer used by the handoff: the BFF names the target (`Bff:Impersonation:Targets`), the page only says `dashboard`.

## Forms — react-hook-form + zod

Admin is the **only** app with `react-hook-form` + `zod` + `@hookform/resolvers`. Use them:

```ts
const form = useForm<Schema>({ resolver: zodResolver(schema) });
```

Form layout primitives live in `src/components/list/` (`PageHeader`, `Field`, `FormShell`, `FormSection`, `FormActions`, `Pagination`, `ErrorBand`).

## Permissions — fetched, hydrated, gated

- The JWT carries only role names. Admin fetches the permission set separately: `GET /api/v1/identity/permissions` (`getMyPermissions`), cached under `tl.admin.permissions`.
- `AuthProvider` hydrates them in an effect keyed on subject change and exposes `permissionsHydrated` to avoid a 403 flash on first paint.
- **Route gating:** wrap gated route elements in `<RouteGuard perms={[IdentityPermissions.Users.View]}>…</RouteGuard>`. It renders a "Resolving permissions" state while `!permissionsHydrated`, else `<ForbiddenView missing={…}/>`. (`ProtectedRoute` also accepts a `permissions?` prop.)
- **Looking into a tenant:** a product admin's session is in root. A card on a tenant's page sends that tenant in the `tenant` header (`searchUsers({ tenantId })`, `getUserRoles(id, tenantId)`, `getTenantTheme(tenantId)`), which the framework scopes to that tenant for root product admins only, with the product admin's own permissions. **The product admin only reads inside a tenant (D-44):** the framework refuses every write sent with the header (403 `Multitenancy.RootReadOnly`), so no card on a tenant's page writes. A change to a tenant's users, roles or branding is its Admins' job, in the dashboard.
- **The product admin's writes on a tenant** are the root endpoints on the tenant record (activation, retry provisioning, renew, adjust validity) and "Restore admin access" (`RestoreAdminDialog`, `POST /api/v1/identity/tenants/{id}/restore-admin`, `Users.RestoreAdmin`): an address becomes the tenant's Admin again, its active Admins are e-mailed, and it is audited. "Invite a member" (`InviteToTenantDialog`, `POST /api/v1/identity/tenants/{id}/invitations`, `Users.InviteToTenant`) invites an address in the tenant's name, as a member without roles; the tenant's Admins give the roles. Both dialogs are `components/tenants/tenant-address-dialog.tsx` and need a reason, which the tenant's audit trail records.
- **Locking an account** (`AccountLockDialog` on the user's page, `POST /api/v1/identity/accounts/{id}/lock` and `/unlock`, `Users.Lock`, step 38b) works in every tenant of the account: a lock ends its sessions and refuses its sign-ins until it is unlocked. Both need a reason and are audited in every tenant of the account.
- **Impersonation only reads and needs the user's approval (D-44).** The impersonate dialog sends a request with a reason (`requestImpersonation`); the user approves or denies it in the dashboard; `AccessRequestsCard` on the tenant's page starts an approved request once (`startImpersonation({ requestId })`) then `handOffImpersonation("dashboard")` (framework-ui) posts a one-time code to the dashboard's BFF; no token reaches the page (`security.md`). There is no re-open: a new session needs a new approved request.
- **Permission names, not a permission list.** `src/lib/permissions.ts` holds the names the route guards, menu and buttons check (`IdentityPermissions`, `MultitenancyPermissions`, … frozen objects), so a guard can't carry a typo. The role editor reads every assignable permission from the server's catalog (`GET /api/v1/identity/permissions/catalog`, `src/api/roles.ts`), grouped by resource; group headings are `perm.group.{Resource}` in `roles.json`, and a resource without one shows its name. Never copy the catalog into the console.

## Routing & realtime

- Routes wrap elements in `<RouteGuard perms={…}>` (no per-route Suspense wrapper).
- `RealtimeProvider` is mounted in `App.tsx` and wires only `["NotificationCreated"]`.

## Theme

The Trislab theme of `framework-ui` (dark slate, the orange accent, Inter), with the starter's additions in `src/styles/starter/theme.css` and the product's look in `src/styles/theme.css` ([docs/theme.md](../../../docs/theme.md)). `--color-accent-signal` is the primary colour. No colour anywhere else.

## Add-a-page deltas (on top of shared steps)

- Use RHF + zod for any form.
- If the endpoint requires a permission, mirror the constant in `src/lib/permissions.ts` and wrap the route in `<RouteGuard perms={[…]}>`. Every route but the sign-in pages has a guard, even one whose permission is Basic (the notifications inbox), so the page and the API stay in step.
- Playwright: `seedAuthedSession` here also pre-seeds `tl.admin.permissions` so `RouteGuard` passes on first paint.
