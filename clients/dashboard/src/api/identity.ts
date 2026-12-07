import { apiFetch } from "@/lib/api-client";
import { fetchAllPages } from "./paged";
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

// -----------------------------
// Types
// -----------------------------

export type UserDto = Schemas["UserDto"];

export type UserRoleDto = Schemas["UserRoleDto"];

export type RoleDto = Schemas["RoleDto"];

/** An invitation into the caller's tenant (`POST/GET /identity/invitations`). */
export type InvitationDto = Schemas["InvitationDto"];

/** What a user picker shows (`GET /identity/users/lookup`): no e-mail, phone or status. */
export type UserLookupDto = Schemas["UserLookupDto"];

// -----------------------------
// Users
// -----------------------------

/**
 * Persist a durable avatar URL on the authenticated user. Typically the publicUrl returned
 * by the Files module after a presigned upload; pass null/empty to clear.
 */
export async function setProfileImage(imageUrl: string | null): Promise<void> {
  await apiFetch<void>(`/api/v1/identity/profile/image`, {
    method: "PUT",
    body: JSON.stringify({ imageUrl }),
  });
}

/** Fetch the authenticated user's full profile (name, email, phone, imageUrl, etc.). */
/**
 * The signed-in user's effective permissions. The JWT carries only role names;
 * permissions are resolved server-side per role here. The auth context calls
 * this after login and on subject changes so gated UI reflects the live grants.
 */
export type MeDto = Schemas["MeDto"];

/** The tenant an accepted invitation opened. */
export type AcceptInvitationResponse = Schemas["AcceptInvitationResponse"];

/**
 * Accepts an invitation. A new or unconfirmed account sends the password it sets (which also confirms the
 * e-mail); a confirmed account must be signed in, and is answered 401 `Identity.InvitationSignInRequired` otherwise.
 */
export async function acceptInvitation(input: {
  token: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  /** False for a confirmed account accepting while signed in. */
  anonymous: boolean;
}): Promise<AcceptInvitationResponse> {
  const { anonymous, ...body } = input;
  return apiFetch<AcceptInvitationResponse>(`/api/v1/identity/invitations/accept`, {
    method: "POST",
    skipAuth: anonymous,
    body: JSON.stringify(body),
  });
}

/** The shortest search `GET /users/lookup` takes. */
/** The lookup every member may call (Users.Pick): active users only, by a search or by ids, never their e-mail. */
async function lookupUsers(params: { search?: string; ids?: string[]; limit?: number }): Promise<UserLookupDto[]> {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  for (const id of params.ids ?? []) query.append("ids", id);
  if (params.limit) query.set("limit", String(params.limit));
  return (await apiFetch<UserLookupDto[] | null>(`/api/v1/identity/users/lookup?${query.toString()}`)) ?? [];
}

export const MIN_USER_SEARCH = 2;

function fromLookup(u: UserLookupDto): UserDto {
  return {
    id: u.id,
    userName: u.userName ?? undefined,
    firstName: u.firstName ?? undefined,
    lastName: u.lastName ?? undefined,
    imageUrl: u.imageUrl ?? undefined,
    // The lookup returns active users only, and never their e-mail.
    isActive: true,
    emailConfirmed: true,
  };
}

/**
 * The users a picker offers for a search, in the shape the pickers render. Every user may pick (Users.Pick), so
 * this goes through the lookup, never the Admin-only user list. A search shorter than MIN_USER_SEARCH finds nobody.
 */
export async function pickUsers(search: string, limit = 8): Promise<{ items: UserDto[] }> {
  const term = search.trim();
  if (term.length < MIN_USER_SEARCH) return { items: [] };
  return { items: (await lookupUsers({ search: term, limit })).map(fromLookup) };
}

/** One user's name and picture by id, for showing who wrote or owns something. Null when not an active member. */
export async function lookupUser(id: string): Promise<UserDto | null> {
  const [found] = await lookupUsers({ ids: [id] });
  return found ? fromLookup(found) : null;
}

// -----------------------------
// Roles
// -----------------------------

export async function listRoles(): Promise<RoleDto[]> {
  // The endpoint is paged, but every caller wants the flat list: read every page.
  return fetchAllPages<RoleDto>(`/api/v1/identity/roles`);
}

// One row in the host's permission catalog. Mirrors
// Trislab.Modules.Identity.Contracts.DTOs.PermissionCatalogEntryDto. The catalog
// endpoint is the single source of truth — every module's permissions land
// here at startup, filtered to the caller's tenant context (Admin set for
// regular tenants; Admin + Root set for the root tenant).
export type PermissionCatalogEntryDto = Schemas["PermissionCatalogEntryDto"];

export async function getPermissionsCatalog(): Promise<PermissionCatalogEntryDto[]> {
  return apiFetch<PermissionCatalogEntryDto[]>(`/api/v1/identity/permissions/catalog`);
}

// -----------------------------
// User sessions (admin)
// -----------------------------

export async function adminRevokeAllUserSessions(
  userId: string,
): Promise<{ revokedCount: number }> {
  return apiFetch<{ revokedCount: number }>(
    `/api/v1/identity/users/${encodeURIComponent(userId)}/sessions/revoke-all`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

// -----------------------------
// Groups
// -----------------------------

export type GroupDto = Schemas["GroupDto"];

export type GroupMemberDto = Schemas["GroupMemberDto"];

// -----------------------------
// Impersonation
// -----------------------------

// The API's types come from its OpenAPI document (src/api/generated/schema.d.ts, scripts/api-contract.mjs).
export type ImpersonationResponse = Schemas["ImpersonationResponse"];

/**
 * What the BFF answers to an end (D-46): no token. `restored` says the impersonator's own session in this app is back;
 * false when there is none (a product admin handed over from the admin console), and the session has ended.
 */
export type EndImpersonationResponse = { restored: boolean };

// Impersonation only reads and needs the user's approval (the framework's D-44 rule): the actor requests access
// with a reason, the user approves or denies it here, and only an approved request starts, once. The user can
// deny it at any time, which also ends the impersonation it started.

/** The request's status as the API computes it. */
export type ImpersonationRequestStatus = Schemas["ImpersonationRequestStatus"];
export type ImpersonationRequestDto = Schemas["ImpersonationRequestDto"];

const IMPERSONATION = "/api/v1/identity/impersonation";

/**
 * Requests to impersonate the caller that still need an answer, and approved or used ones the caller can still
 * take back. Needs Impersonation.Respond, which every user has.
 */
export async function getMyImpersonationRequests(): Promise<ImpersonationRequestDto[]> {
  return apiFetch<ImpersonationRequestDto[]>(`${IMPERSONATION}/requests/mine`);
}

export async function approveImpersonationRequest(id: string): Promise<ImpersonationRequestDto> {
  return apiFetch<ImpersonationRequestDto>(`${IMPERSONATION}/requests/${encodeURIComponent(id)}/approve`, {
    method: "POST",
  });
}

/** Denies a request, or takes an approval back; an impersonation it started ends. */
export async function denyImpersonationRequest(id: string): Promise<ImpersonationRequestDto> {
  return apiFetch<ImpersonationRequestDto>(`${IMPERSONATION}/requests/${encodeURIComponent(id)}/deny`, {
    method: "POST",
  });
}

export async function endImpersonation(): Promise<EndImpersonationResponse> {
  return apiFetch<EndImpersonationResponse>(`/api/v1/identity/impersonation/end`, {
    method: "POST",
  });
}

// -----------------------------
// Profile update (PUT /identity/profile)
// -----------------------------

export type UpdateProfileInput = {
  /**
   * The profile the form was seeded from, and the ETag that read carried. Both come from the
   * caller rather than from a read inside the save: the lost update this guards against happens
   * between the moment the user saw the values and the moment they press save, so a tag fetched
   * inside the save has no chance of being stale and no chance of catching anything.
   */
  profile: UserDto;
  expectedETag: string | null;
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string | null;
  /** BCP 47 UI language tag persisted on the user (drives the JWT locale claim). */
  locale: string | null;
};

/**
 * Reads the profile along with the ETag the server publishes for it. The tag is the
 * profile's version marker: echoing it back in `If-Match` on the PUT below is what lets
 * the server reject a save built from a snapshot someone else has since changed.
 *
 * Use this as the read that populates an edit form, and hand the tag it returns back to
 * {@link updateMyProfile}. A tag read at save time cannot detect anything.
 */
export async function getMyProfileWithETag(): Promise<{ profile: UserDto; etag: string | null }> {
  let etag: string | null = null;
  const profile = await apiFetch<UserDto>("/api/v1/identity/profile", {
    onResponse: (response) => {
      // Strip a `W/` prefix rather than pass it through. The endpoint only ever emits a strong
      // validator, so a weak one is an artefact of the transport: a compressing edge (Cloudflare
      // does this by default once it re-encodes a response) downgrades the tag it forwards. Sending
      // it back as-is means the server drops it under the strong comparison `If-Match` mandates and
      // answers 412 forever, which is a profile the user can never save.
      const header = response.headers.get("ETag");
      etag = header ? header.replace(/^W\//, "") : null;
    },
  });
  return { profile, etag };
}

/**
 * Updates the authenticated user's profile. Maps to UpdateUserCommand server-side. The image
 * goes through its own endpoint, and the e-mail address can't be changed here (it needs a
 * confirmation flow) — this is for the editable profile fields surfaced in settings/profile. The unedited fields come off `input.profile`, the copy
 * the form was seeded from, so they keep their values instead of being nulled.
 *
 * The PUT carries `If-Match` with that same copy's ETag, so the server answers 412 when the
 * profile moved after the user last saw it, instead of accepting a full representation built
 * from a stale snapshot and blanking the concurrent change. A 412 is NOT retried here: the only
 * body this function has is the one the user typed against the old values, and resending it
 * against a fresh tag performs exactly the overwrite the 412 exists to prevent. The caller
 * decides — normally by telling the user the profile changed and asking for a deliberate re-save.
 */
export async function updateMyProfile(input: UpdateProfileInput): Promise<void> {
  const { profile, expectedETag } = input;
  await apiFetch<unknown>(`/api/v1/identity/profile`, {
    method: "PUT",
    headers: expectedETag ? { "If-Match": expectedETag } : undefined,
    body: JSON.stringify({
      id: profile.id,
      firstName: input.firstName ?? profile.firstName ?? null,
      lastName: input.lastName ?? profile.lastName ?? null,
      phoneNumber: input.phoneNumber ?? profile.phoneNumber ?? null,
      locale: input.locale ?? profile.locale ?? null,
      deleteCurrentImage: false,
    }),
  });
}

// -----------------------------
// Password reset trio (anonymous; require explicit tenant header)
// -----------------------------

/**
 * Step 1 of the forgot-password flow. The server resolves the user by
 * (email, tenant), generates a reset token, and emails a link of the form
 * `<host>/reset-password?token=...&email=...&tenant=...`. Server always
 * returns 200 regardless of whether the email exists — never leak account
 * presence to the caller.
 */
export async function requestPasswordReset(input: { email: string }): Promise<void> {
  await apiFetch<string>(`/api/v1/identity/forgot-password`, {
    method: "POST",
    skipAuth: true,
    body: JSON.stringify({ email: input.email }),
  });
}

/**
 * Step 2 of the forgot-password flow. The caller carries (token, email,
 * tenant) from the emailed link plus a new password from the form. The
 * server validates the token via UserManager.ResetPasswordAsync and
 * persists the new hash. Existing JWTs remain valid until natural expiry —
 * the UI should bounce the user to /login to acquire a fresh session.
 */
export async function resetPassword(input: {
  email: string;
  password: string;
  token: string;
  /** Only when the link names one: users are global. */
  tenant?: string;
}): Promise<void> {
  await apiFetch<string>(`/api/v1/identity/reset-password`, {
    method: "POST",
    skipAuth: true,
    headers: input.tenant ? { tenant: input.tenant } : {},
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      token: input.token,
    }),
  });
}

/**
 * Confirm-email link landing. The link carries (userId, code, tenant); the owner sets the account's password
 * here, which proves the address. The tenant goes in the header the endpoint reads. Returns the server's
 * confirmation message on 2xx.
 */
export async function confirmEmail(input: {
  userId: string;
  code: string;
  tenant: string;
  password: string;
}): Promise<string> {
  return apiFetch<string>(`/api/v1/identity/confirm-email`, {
    method: "POST",
    skipAuth: true,
    headers: { tenant: input.tenant },
    body: JSON.stringify({ userId: input.userId, code: input.code, password: input.password }),
  });
}

// -----------------------------
// Password change (authenticated)
// -----------------------------

// -----------------------------
// Two-factor enrollment (TOTP)
// -----------------------------

export type TwoFactorEnrollmentResponse = Schemas["TwoFactorEnrollmentResponse"];

