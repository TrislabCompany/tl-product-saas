import { apiFetch } from "@/lib/api-client";
import type { components } from "./generated/schema";

// Machines use service accounts (D-46, the framework's Identity module): a tenant's admin creates one with roles and
// gives it API keys. A key's secret, `tlk_<prefix>_<secret>`, is shown once, when it is created; the API keeps only
// its hash. A machine exchanges the key for a short access token at `POST /api/v1/identity/token/key`.

type Schemas = components["schemas"];

export type ServiceAccountDto = Schemas["ServiceAccountDto"];
export type ApiKeyDto = Schemas["ApiKeyDto"];
export type CreatedApiKeyDto = Schemas["CreatedApiKeyDto"];

const BASE = "/api/v1/identity/service-accounts";

/** Who may see the service accounts, and who may create, change and delete them and their keys. */
export const SERVICE_ACCOUNTS_VIEW = "Permissions.ServiceAccounts.View";
export const SERVICE_ACCOUNTS_MANAGE = "Permissions.ServiceAccounts.Manage";
/** Giving a service account roles needs this too, as for a person. */
export const USERS_MANAGE_ROLES = "Permissions.Users.ManageRoles";

/** The lifetimes a key may be given, in days; the API accepts 1 to 365. */
export const KEY_LIFETIMES_DAYS = [30, 90, 365] as const;

export async function listServiceAccounts(): Promise<ServiceAccountDto[]> {
  return (await apiFetch<ServiceAccountDto[] | null>(BASE)) ?? [];
}

export function createServiceAccount(input: { name: string; roles: string[] }): Promise<ServiceAccountDto> {
  return apiFetch<ServiceAccountDto>(BASE, {
    method: "POST",
    body: JSON.stringify({ name: input.name, roles: input.roles.length > 0 ? input.roles : null }),
  });
}

export async function deleteServiceAccount(id: string): Promise<void> {
  await apiFetch<void>(`${BASE}/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function createApiKey(input: { serviceAccountId: string; name: string; expiresInDays: number }): Promise<CreatedApiKeyDto> {
  return apiFetch<CreatedApiKeyDto>(`${BASE}/${encodeURIComponent(input.serviceAccountId)}/keys`, {
    method: "POST",
    body: JSON.stringify({ name: input.name, expiresInDays: input.expiresInDays }),
  });
}

export async function revokeApiKey(input: { serviceAccountId: string; keyId: string }): Promise<void> {
  await apiFetch<void>(
    `${BASE}/${encodeURIComponent(input.serviceAccountId)}/keys/${encodeURIComponent(input.keyId)}`,
    { method: "DELETE" },
  );
}
