import { apiFetch } from "@/lib/api-client";
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

export type RoleDto = Schemas["RoleDto"];

/** One permission of the server's catalog: its name, description, resource and whether it is Basic or root-only. */
export type PermissionCatalogEntryDto = Schemas["PermissionCatalogEntryDto"];

/** The permissions of one resource, in the order the catalog lists them. */
export type PermissionGroup = {
  resource: string;
  entries: PermissionCatalogEntryDto[];
};

export type UpsertRoleInput = {
  /** Pass empty string to create a new role; existing GUID to update. */
  id: string;
  name: string;
  description?: string | null;
};

export type UpdateRolePermissionsInput = {
  roleId: string;
  permissions: string[];
};

const ROOT = "/api/v1/identity";

export async function listRoles(): Promise<RoleDto[]> {
  // The endpoint is paged (`PagedResponse<RoleDto>` → `{ items, … }`), but every
  // caller here wants the flat list. Unwrap defensively so a bare array still works.
  const result = await apiFetch<RoleDto[] | { items?: RoleDto[] }>(`${ROOT}/roles`);
  if (Array.isArray(result)) return result;
  return result.items ?? [];
}

export function getRole(id: string): Promise<RoleDto> {
  return apiFetch<RoleDto>(`${ROOT}/roles/${encodeURIComponent(id)}`);
}

export function getRoleWithPermissions(id: string): Promise<RoleDto> {
  // Note: this endpoint is mapped at `/{id:guid}/permissions` under the
  // identity group, NOT under `/roles/`. Server-side asymmetry preserved.
  return apiFetch<RoleDto>(`${ROOT}/${encodeURIComponent(id)}/permissions`);
}

export function upsertRole(input: UpsertRoleInput): Promise<RoleDto> {
  return apiFetch<RoleDto>(`${ROOT}/roles`, {
    method: "POST",
    body: JSON.stringify({
      id: input.id,
      name: input.name,
      description: input.description ?? null,
    }),
  });
}

export function deleteRole(id: string): Promise<void> {
  return apiFetch<void>(`${ROOT}/roles/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function updateRolePermissions(input: UpdateRolePermissionsInput): Promise<string> {
  return apiFetch<string>(`${ROOT}/${encodeURIComponent(input.roleId)}/permissions`, {
    method: "PUT",
    body: JSON.stringify({ roleId: input.roleId, permissions: input.permissions }),
  });
}

/**
 * Every permission a role here may hold, from the server's registry. The root tenant's catalog also has the
 * root-only permissions; nothing is copied into the console, so a module's new permission shows by itself.
 */
export function getPermissionCatalog(): Promise<PermissionCatalogEntryDto[]> {
  return apiFetch<PermissionCatalogEntryDto[]>(`${ROOT}/permissions/catalog`);
}

/** Buckets the catalog by resource, keeping the server's order (its registration order). */
export function groupPermissions(entries: readonly PermissionCatalogEntryDto[]): PermissionGroup[] {
  const groups = new Map<string, PermissionCatalogEntryDto[]>();
  for (const entry of entries) {
    const bucket = groups.get(entry.resource);
    if (bucket) bucket.push(entry);
    else groups.set(entry.resource, [entry]);
  }
  return [...groups].map(([resource, items]) => ({ resource, entries: items }));
}
