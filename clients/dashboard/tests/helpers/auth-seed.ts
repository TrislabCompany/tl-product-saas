import type { Page } from "@playwright/test";

/**
 * Seed an authenticated session before React boots, so tests targeting protected routes don't bounce to /login.
 *
 * The browser holds no token (D-46): the web app's BFF keeps the session, and the app asks `GET /bff/session` whether
 * there is one, then who the user is (`GET /identity/me`, mockMe) and what they may do (`GET /identity/permissions`:
 * installShellMocks stubs it with SHELL_PERMISSIONS; permission-gated specs re-mock it with the grants they need, see
 * tests/system/trash.spec.ts).
 */
export type SeededUser = {
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
  tenant: string;
  /**
   * Inert — the app reads permissions from GET /identity/permissions only.
   * To grant permissions in a spec, mock that endpoint.
   */
  permissions?: string[];
};

/** The BFF's routes that start a session (`BffOptions.TokenRoutes`): a successful POST to one signs the browser in. */
const TOKEN_ROUTES = /\/api\/v1\/identity\/(token\/(issue|select|switch)|impersonation\/end)$/;

/**
 * Answers `GET /bff/session` as the BFF would: signed in or not at first, signed in after a successful sign-in, tenant
 * choice or switch (a token route), and signed out after `POST /bff/logout`. The app reads the session again after
 * each (framework-ui's SessionProvider), so a mock that never changed its answer would undo them.
 */
export async function mockBffSession(page: Page, isSignedIn: boolean) {
  let signedIn = isSignedIn;
  page.on("response", (response) => {
    const request = response.request();
    if (request.method() === "POST" && response.ok() && TOKEN_ROUTES.test(new URL(request.url()).pathname)) {
      signedIn = true;
    }
  });
  await page.route("**/bff/logout", async (route) => {
    signedIn = false;
    await route.fulfill({ status: 204 });
  });
  await page.route("**/bff/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ isSignedIn: signedIn, tenantSelection: null, twoFactorRequired: false }),
    }),
  );
}

export async function seedAuthedSession(page: Page, user: SeededUser) {
  // No permissions unless a spec grants some (grantPermissions, installShellMocks or its own route). This default is a
  // route of the browser context, and the page's own routes always win over the context's, so a spec's grant wins
  // whether it is registered before or after the seed. Without an answer at all, SessionProvider would read the
  // session as failed, not as a user without permissions.
  await page.context().route("**/api/v1/identity/permissions", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await mockBffSession(page, true);
  await mockMe(page, user);
}

/**
 * Who the user is comes from GET /identity/me (D-46). Answer it with the seeded user (and, while impersonating, the
 * operator), so every spec that seeds a session sees its name.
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

/** The original operator behind an impersonation session (`impersonation` of GET /identity/me). */
export type ImpersonationActor = {
  userId: string;
  tenant: string;
  name: string;
};

/**
 * Seed an IMPERSONATION session: the BFF's session is the impersonated user's, and `GET /identity/me` names the
 * operator behind it, which is what marks the session as an impersonation.
 */
export async function seedImpersonationSession(
  page: Page,
  user: SeededUser,
  actor: ImpersonationActor,
) {
  await mockBffSession(page, true);
  await mockMe(page, user, actor);
}

/**
 * Default test user — keep this consistent across specs so the captured
 * profile-id assertions stay stable.
 */
export const TEST_USER: SeededUser = {
  sub: "u-test-1",
  email: "alice@acme.com",
  firstName: "Alice",
  lastName: "Nguyen",
  tenant: "acme",
  permissions: [],
};

/** The subject an operator impersonates in the impersonation specs. */
export const IMPERSONATED_USER: SeededUser = {
  sub: "u-impersonated-1",
  email: "dan@acme.com",
  firstName: "Dan",
  lastName: "Mueller",
  tenant: "acme",
  permissions: [],
};

/** The operator driving the impersonation specs. */
export const OPERATOR_ACTOR: ImpersonationActor = {
  userId: "op-root-1",
  tenant: "root",
  name: "Root Operator",
};
