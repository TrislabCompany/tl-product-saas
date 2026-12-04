/**
 * Permission names the console's route guards, menu and buttons check, mirrored from the server's *Permissions.cs
 * registries so a guard can't carry a typo (`IdentityPermissions.Users.View`).
 *
 * Only names live here. The role editor reads every assignable permission, with its description, from the server's
 * catalog (`GET /api/v1/identity/permissions/catalog`, `src/api/roles.ts`), so a new server permission shows there
 * without a change here. Mirror a constant only when a guard or a button needs it.
 * Convention follows the server: `Permissions.{Resource}.{Action}`.
 */

export const IdentityPermissions = Object.freeze({
  Users: {
    View: "Permissions.Users.View",
    Search: "Permissions.Users.Search",
    Create: "Permissions.Users.Create",
    Update: "Permissions.Users.Update",
    Delete: "Permissions.Users.Delete",
    Export: "Permissions.Users.Export",
    ManageRoles: "Permissions.Users.ManageRoles",
    Impersonate: "Permissions.Users.Impersonate",
    RestoreAdmin: "Permissions.Users.RestoreAdmin",
    Lock: "Permissions.Users.Lock",
    InviteToTenant: "Permissions.Users.InviteToTenant",
  },
  UserRoles: {
    View: "Permissions.UserRoles.View",
    Update: "Permissions.UserRoles.Update",
  },
  Roles: {
    View: "Permissions.Roles.View",
    Create: "Permissions.Roles.Create",
    Update: "Permissions.Roles.Update",
    Delete: "Permissions.Roles.Delete",
  },
  RoleClaims: {
    View: "Permissions.RoleClaims.View",
    Update: "Permissions.RoleClaims.Update",
  },
  Sessions: {
    View: "Permissions.Sessions.View",
    Revoke: "Permissions.Sessions.Revoke",
    ViewAll: "Permissions.Sessions.ViewAll",
    RevokeAll: "Permissions.Sessions.RevokeAll",
  },
  ServiceAccounts: {
    View: "Permissions.ServiceAccounts.View",
    Manage: "Permissions.ServiceAccounts.Manage",
  },
  SignInPolicy: {
    View: "Permissions.SignInPolicy.View",
    Manage: "Permissions.SignInPolicy.Manage",
  },
  Impersonation: {
    View: "Permissions.Impersonation.View",
    Revoke: "Permissions.Impersonation.Revoke",
    Respond: "Permissions.Impersonation.Respond",
  },
} as const);

export const MultitenancyPermissions = Object.freeze({
  Tenants: {
    View: "Permissions.Tenants.View",
    Create: "Permissions.Tenants.Create",
    Update: "Permissions.Tenants.Update",
    UpgradeSubscription: "Permissions.Tenants.UpgradeSubscription",
  },
} as const);

export const BillingPermissions = Object.freeze({
  View: "Permissions.Billing.View",
  Manage: "Permissions.Billing.Manage",
} as const);

export const AuditingPermissions = Object.freeze({
  AuditTrails: {
    View: "Permissions.AuditTrails.View",
    ViewCrossTenant: "Permissions.AuditTrails.ViewCrossTenant",
  },
} as const);

export const WebhooksPermissions = Object.freeze({
  Subscriptions: {
    View: "Permissions.Webhooks.View",
    Create: "Permissions.Webhooks.Create",
    Delete: "Permissions.Webhooks.Delete",
    Test: "Permissions.Webhooks.Test",
  },
} as const);

export const NotificationPermissions = Object.freeze({
  Inbox: {
    View: "Permissions.Notifications.Inbox.View",
    MarkRead: "Permissions.Notifications.Inbox.MarkRead",
  },
} as const);

/** The platform's own permissions (the framework's SystemPermissions). */
export const SystemPermissions = Object.freeze({
  /** The health report with every check's details (`GET /api/health/details`); not Basic. */
  Health: {
    View: "Permissions.Health.View",
  },
} as const);
