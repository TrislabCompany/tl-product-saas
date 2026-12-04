import { apiFetch } from "@/lib/api-client";
import type { PagedResponse } from "@/lib/api-types";
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

export type { PagedResponse } from "@/lib/api-types";

export type TenantExpiryState = "Active" | "InGrace" | "Expired" | (string & {});

// The API's types come from its OpenAPI document (src/api/generated/schema.d.ts, scripts/api-contract.mjs).
export type TenantDto = Schemas["TenantDto"];

/** The status endpoint's view of a tenant: the list's fields, the plan and where it is in its expiry. */
export type TenantStatusDto = Omit<Schemas["TenantStatusDto"], "expiryState"> & { expiryState: TenantExpiryState };

export type ListTenantsParams = {
  pageNumber?: number;
  pageSize?: number;
  sort?: string;
};

export type CreateTenantInput = {
  id: string;
  name: string;
  adminEmail: string;
  adminPassword: string;
  issuer: string;
  connectionString?: string | null;
  /** Plan key to subscribe the tenant to. Omitted → server falls back to the default/trial plan. */
  planKey?: string | null;
};

export type RenewTenantResponse = Schemas["RenewTenantCommandResponse"];
export type AdjustTenantValidityResponse = Schemas["AdjustTenantValidityCommandResponse"];
export type CreateTenantResponse = Schemas["CreateTenantCommandResponse"];
export type TenantLifecycleResult = Schemas["TenantLifecycleResultDto"];
export type TenantProvisioningStep = Schemas["TenantProvisioningStepDto"];
export type TenantProvisioningStatus = Schemas["TenantProvisioningStatusDto"];

export async function listTenants(params: ListTenantsParams = {}): Promise<PagedResponse<TenantDto>> {
  const query = new URLSearchParams();
  query.set("PageNumber", String(params.pageNumber ?? 1));
  query.set("PageSize", String(params.pageSize ?? 10));
  if (params.sort) query.set("Sort", params.sort);
  return apiFetch<PagedResponse<TenantDto>>(`/api/v1/tenants/?${query.toString()}`);
}

export async function getTenantStatus(id: string): Promise<TenantStatusDto> {
  return apiFetch<TenantStatusDto>(`/api/v1/tenants/${encodeURIComponent(id)}/status`);
}

export async function getTenantProvisioningStatus(id: string): Promise<TenantProvisioningStatus> {
  return apiFetch<TenantProvisioningStatus>(`/api/v1/tenants/${encodeURIComponent(id)}/provisioning`);
}

export async function createTenant(input: CreateTenantInput): Promise<CreateTenantResponse> {
  return apiFetch<CreateTenantResponse>(`/api/v1/tenants/`, {
    method: "POST",
    body: JSON.stringify({
      id: input.id,
      name: input.name,
      adminEmail: input.adminEmail,
      adminPassword: input.adminPassword,
      issuer: input.issuer,
      connectionString: input.connectionString ?? null,
      planKey: input.planKey ?? null,
    }),
  });
}

/** Renew a tenant for one more plan term, optionally switching plans. */
export async function renewTenant(id: string, planKey?: string | null): Promise<RenewTenantResponse> {
  return apiFetch<RenewTenantResponse>(`/api/v1/tenants/${encodeURIComponent(id)}/renew`, {
    method: "POST",
    body: JSON.stringify({ tenantId: id, planKey: planKey ?? null }),
  });
}

/**
 * Operator override: set a tenant's ValidUpto directly with NO invoice
 * (comp/correction). Backdating is allowed server-side. Root-operator only —
 * gated by MultitenancyPermissions.Tenants.UpgradeSubscription, same as renew.
 */
export async function adjustTenantValidity(id: string, validUpto: string): Promise<AdjustTenantValidityResponse> {
  return apiFetch<AdjustTenantValidityResponse>(`/api/v1/tenants/${encodeURIComponent(id)}/adjust-validity`, {
    method: "POST",
    body: JSON.stringify({ tenantId: id, validUpto }),
  });
}

export type RestoreAdminAccessOutcome = Schemas["RestoreAdminAccessOutcome"];

/** `adminsNotified`: how many of the tenant's active Admins were told by e-mail. */
export type RestoreAdminAccessResponse = Schemas["RestoreAdminAccessResponse"];

/**
 * Gives a tenant an Admin again, after the operator checked with the customer (D-44): an active member with the
 * address becomes Admin, or the address is invited as Admin. Nothing else changes; the tenant's active Admins are
 * e-mailed and the tenant's audit trail records it. Root operators only (IdentityPermissions.Users.RestoreAdmin).
 */
export async function restoreTenantAdminAccess(
  id: string,
  input: { email: string; reason: string; firstName?: string; lastName?: string },
): Promise<RestoreAdminAccessResponse> {
  return apiFetch<RestoreAdminAccessResponse>(
    `/api/v1/identity/tenants/${encodeURIComponent(id)}/restore-admin`,
    {
      method: "POST",
      body: JSON.stringify({
        email: input.email,
        reason: input.reason,
        firstName: input.firstName || null,
        lastName: input.lastName || null,
      }),
    },
  );
}

export type TenantInvitationDto = Schemas["InvitationDto"];

/**
 * Invites an address into a customer tenant in the tenant's name, as a member without roles; the tenant's Admins
 * give the roles. The tenant's audit trail records who sent it and why. Product admins only
 * (IdentityPermissions.Users.InviteToTenant).
 */
export async function inviteToTenant(
  id: string,
  input: { email: string; reason: string; firstName?: string; lastName?: string },
): Promise<TenantInvitationDto> {
  return apiFetch<TenantInvitationDto>(`/api/v1/identity/tenants/${encodeURIComponent(id)}/invitations`, {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      reason: input.reason,
      firstName: input.firstName || null,
      lastName: input.lastName || null,
    }),
  });
}

export async function changeTenantActivation(id: string, isActive: boolean): Promise<TenantLifecycleResult> {
  return apiFetch<TenantLifecycleResult>(`/api/v1/tenants/${encodeURIComponent(id)}/activation`, {
    method: "POST",
    body: JSON.stringify({ tenantId: id, isActive }),
  });
}

export async function retryTenantProvisioning(id: string): Promise<TenantProvisioningStatus> {
  return apiFetch<TenantProvisioningStatus>(`/api/v1/tenants/${encodeURIComponent(id)}/provisioning/retry`, {
    method: "POST",
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Tenant theme / branding
//
// The theme endpoints are CURRENT-TENANT scoped server-side — they read
// the request's tenant header and act on that tenant's row. The admin
// operator is in the root tenant by default, so we explicitly send
// `tenant: <targetId>` to operate on a different tenant. The server's
// root-operator override middleware permits this for root callers.
// ─────────────────────────────────────────────────────────────────────────

export type PaletteDto = Schemas["PaletteDto"];
export type BrandAssetsDto = Schemas["BrandAssetsDto"];
export type TypographyDto = Schemas["TypographyDto"];
export type LayoutDto = Schemas["LayoutDto"];
export type TenantThemeDto = Schemas["TenantThemeDto"];

/** Fetch a tenant's theme, read through the `tenant` header. Caller needs MultitenancyPermissions.Tenants.ViewTheme. */
export async function getTenantTheme(tenantId: string): Promise<TenantThemeDto> {
  return apiFetch<TenantThemeDto>(`/api/v1/tenants/theme`, {
    headers: { tenant: tenantId },
  });
}

// No write: the platform operator only reads inside a tenant (D-44); the tenant's Admins edit their theme in the
// dashboard.
