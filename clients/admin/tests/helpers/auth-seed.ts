import type { Page } from "@playwright/test";

export type SeededUser = {
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
  tenant: string;
  /** Answered by GET /identity/permissions; a spec that needs other grants mocks that endpoint after seeding. */
  permissions?: string[];
};

/** Answers `GET /bff/session`: a session, or none, and whether a single sign-on waits for the account's code. */
export async function mockBffSession(page: Page, isSignedIn: boolean, twoFactorRequired = false) {
  await page.route("**/bff/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ isSignedIn, tenantSelection: null, twoFactorRequired }),
    }),
  );
}

/**
 * Seed an authenticated session before React boots. The browser holds no token (D-46): the console's web app, its
 * BFF, keeps the session, and the app asks `GET /bff/session` whether there is one, then who the user is
 * (`GET /identity/me`, mockMe) and what they may do (`GET /identity/permissions`, answered with the user's
 * permissions; a later route in a spec wins).
 */
export async function seedAuthedSession(page: Page, user: SeededUser) {
  await page.route("**/api/v1/identity/permissions", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user.permissions ?? []) }),
  );
  await mockBffSession(page, true);
  await mockMe(page, user);
}

/**
 * Who the user is comes from GET /identity/me (D-46). Answer it with the seeded user, so every spec that seeds a
 * session sees its name.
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
