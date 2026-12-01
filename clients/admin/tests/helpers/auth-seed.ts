import type { Page } from "@playwright/test";

const ACCESS_KEY = "tl.admin.accessToken";
const REFRESH_KEY = "tl.admin.refreshToken";
const TENANT_KEY = "tl.admin.tenant";
const PERMS_KEY = "tl.admin.permissions";

export type SeededUser = {
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
  tenant: string;
  permissions?: string[];
};

export function fakeJwt(payload: Record<string, unknown>): string {
  const b64url = (obj: unknown) =>
    // UTF-8 bytes, like the server emits, so non-ASCII claims hit the real decode path.
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return [b64url({ alg: "HS256", typ: "JWT" }), b64url(payload), "sig"].join(".");
}

export async function seedAuthedSession(page: Page, user: SeededUser) {
  // Only ids, like the server's token (D-46).
  const payload = {
    sub: user.sub,
    tenant: user.tenant,
    sess: "s-test",
    exp: Math.floor(Date.now() / 1000) + 3600,
    iat: Math.floor(Date.now() / 1000),
  };
  const accessToken = fakeJwt(payload);
  await mockMe(page, user);

  await page.addInitScript(
    ({ access, refresh, tenant, perms, accessKey, refreshKey, tenantKey, permsKey }) => {
      localStorage.setItem(accessKey, access);
      localStorage.setItem(refreshKey, refresh);
      localStorage.setItem(tenantKey, tenant);
      // Pre-seed permissions so RouteGuard sees them on first paint.
      // The runtime auth context still re-hydrates from /identity/permissions
      // after mount; tests should mock that endpoint to keep the in-memory
      // permissions consistent across the route's lifetime.
      localStorage.setItem(permsKey, JSON.stringify(perms));
    },
    {
      access: accessToken,
      refresh: "fake-refresh-token",
      tenant: user.tenant,
      perms: user.permissions ?? [],
      accessKey: ACCESS_KEY,
      refreshKey: REFRESH_KEY,
      tenantKey: TENANT_KEY,
      permsKey: PERMS_KEY,
    },
  );
}

/**
 * The access token carries only ids (D-46); the app reads the name and e-mail from GET /identity/me. Answer it with
 * the seeded user (and, while impersonating, the operator), so every spec that seeds a session sees its name.
 */
export async function mockMe(page: Page, user: SeededUser, actor?: { userId: string; tenant: string; name: string }) {
  await page.route("**/api/v1/identity/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: user.sub,
        tenantId: user.tenant,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        displayName: `${user.firstName} ${user.lastName}`.trim() || user.email,
        imageUrl: null,
        locale: null,
        roles: [],
        impersonation: actor ? { actorUserId: actor.userId, actorTenantId: actor.tenant, actorDisplayName: actor.name } : null,
      }),
    }),
  );
}

export const TEST_USER: SeededUser = {
  sub: "u-test-1",
  email: "admin@root.com",
  firstName: "Root",
  lastName: "Admin",
  tenant: "root",
  permissions: [],
};
