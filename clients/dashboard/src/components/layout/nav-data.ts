import {
  Activity,
  CreditCard,
  FolderOpen,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  UsersRound,
  Wallet,
  Wifi,
} from "lucide-react";
import type { ParseKeys, TFunction } from "i18next";
import { ALL_TRASH_PERMISSIONS } from "@/lib/trash-permissions";
import { isGranted, type RouteGate } from "@/auth/route-gate";
import { dashboardModules } from "@/modules/modules.g";
import type { ModuleNavItem, ModuleNavSection } from "@/modules/types";

export type NavSpec = {
  to: string;
  /** `common` namespace key resolved at render time (labels localize live); a module's items carry `ns: "modules"`. */
  labelKey: ParseKeys<"common">;
  /** The namespace of `labelKey` when it is not `common`: the menu texts the modules bring (src/modules/*). */
  ns?: "modules";
  icon: React.ComponentType<{ className?: string }>;
  /**
   * Permission required to see this item. Items without a `perm` are visible to
   * every authenticated tenant user; gated items are hidden when the current
   * user (or impersonated user) lacks the permission, so they never land on a
   * page the API will reject with 403.
   */
  perm?: string;
  /**
   * Visible only if the user holds *at least one* of these permissions. Use for
   * an item that fronts several independently-gated sub-views (e.g. Trash, whose
   * tabs each require a different permission) — the entry should show as long as
   * the user can reach any one of them. Combined with `perm` via AND.
   */
  anyPerm?: readonly string[];
};

export type NavSection = {
  id: string;
  /** `common` namespace key resolved at render time. */
  captionKey: ParseKeys<"common">;
  /** The namespace of `captionKey` when it is not `common`. */
  ns?: "modules";
  /** Section-level icon used as a fallback when the sidebar is
   *  collapsed and the section is rendered as a stack of item icons. */
  icon: React.ComponentType<{ className?: string }>;
  items: NavSpec[];
};

// The menu entries of the modules come from src/modules/<module>/module.ts, collected by
// scripts/generate-modules.py into modules.g.ts: adding a module edits no line of this file. The keys are in
// the module's own texts (the `modules` namespace).
// A module's item or section is a NavSpec / NavSection whose text is in that namespace; the cast is the one place
// where a module's key (a plain string in its module.ts) is typed as the menu's.
const moduleItem = (i: ModuleNavItem): NavSpec => ({ ...i, labelKey: i.labelKey as ParseKeys<"common">, ns: "modules" });
const moduleSection = (s: ModuleNavSection): NavSection => ({
  ...s,
  captionKey: s.captionKey as ParseKeys<"common">,
  ns: "modules",
  items: s.items.map(moduleItem),
});

/** The text of a menu item or section caption: in `common`, or in the `modules` namespace for a module's. */
export function navText(t: TFunction<"common">, key: ParseKeys<"common">, ns?: "modules"): string {
  if (ns) return (t as unknown as (k: string, o: { ns: string }) => string)(key, { ns });
  return t(key);
}

// Top-level items live OUTSIDE any section. Overview opens the app;
// Settings is account-scoped and lives at the very bottom.
export const topNavTop: NavSpec[] = [
  { to: "/", labelKey: "nav.overview", icon: LayoutDashboard },
  // Each gate mirrors the permission the page's primary list endpoint enforces
  // server-side (Chat → channels list, Files → /files/mine). Same convention
  // as trash-permissions.ts: if the endpoint's permission changes, mirror it.
  ...dashboardModules.flatMap((m) => m.topNav).map(moduleItem),
  { to: "/files", labelKey: "nav.myFiles", icon: FolderOpen, perm: "Permissions.Files.Upload" },
];

export const topNavBottom: NavSpec[] = [
  { to: "/settings", labelKey: "nav.settings", icon: Settings },
];

// Section accordion. Single-select — only one section open at a time.
export const sections: NavSection[] = [
  {
    id: "operations",
    captionKey: "nav.section.operations",
    icon: Activity,
    items: [
      // Live activity is SSE-backed; the stream is auth-only (no permission), so no gate.
      { to: "/activity", labelKey: "nav.liveActivity", icon: Activity },
      { to: "/subscription", labelKey: "nav.subscription", icon: CreditCard, perm: "Permissions.Billing.View" },
      { to: "/wallet", labelKey: "nav.wallet", icon: Wallet, perm: "Permissions.Billing.View" },
      { to: "/invoices", labelKey: "nav.invoices", icon: Receipt, perm: "Permissions.Billing.View" },
    ],
  },
  // The sections of the modules, in the modules' order (src/modules/<module>/module.ts).
  ...dashboardModules.flatMap((m) => m.sections).map(moduleSection),
  {
    id: "identity",
    captionKey: "nav.section.identity",
    icon: Users,
    items: [
      // Gate the identity-management pages on a manage permission (not View): View Users/Roles/Groups
      // are IsBasic so every member holds them (the chat/user picker relies on Users.View), but only
      // managers should see these admin pages. Basic lacks the *.Update perms, so the items hide for them.
      { to: "/identity/users", labelKey: "nav.users", icon: Users, perm: "Permissions.Users.Update" },
      { to: "/identity/roles", labelKey: "nav.roles", icon: ShieldCheck, perm: "Permissions.Roles.Update" },
      { to: "/identity/groups", labelKey: "nav.groups", icon: UsersRound, perm: "Permissions.Groups.Update" },
      // module-identity's pages, like the three above: every session of the tenant, and whether its members
      // must sign in through one single sign-on provider.
      { to: "/identity/sessions", labelKey: "nav.sessions", icon: Wifi, perm: "Permissions.Sessions.ViewAll" },
      { to: "/identity/sign-in-policy", labelKey: "nav.signInPolicy", icon: KeyRound, perm: "Permissions.SignInPolicy.View" },
    ],
  },
  {
    id: "system",
    captionKey: "nav.section.system",
    icon: HeartPulse,
    items: [
      // Health reads GET /api/health/details, which needs Health.View (Admins, not Basic).
      { to: "/system/health", labelKey: "nav.health", icon: HeartPulse, perm: "Permissions.Health.View" },
      { to: "/system/audits", labelKey: "nav.audits", icon: ScrollText, perm: "Permissions.AuditTrails.View" },
      // Trash fronts five tabs, each gated on a different resource's restore /
      // view-trash permission. Show the entry if the user can reach any tab; the
      // page hides the individual tabs they can't (see trash-permissions.ts).
      { to: "/system/trash", labelKey: "nav.trash", icon: Trash2, anyPerm: ALL_TRASH_PERMISSIONS },
    ],
  },
];

/** True when the user satisfies the item's gates: the single `perm` (if any)
 *  AND at least one of `anyPerm` (if any). Ungated items are always visible. */
function isNavItemVisible(item: NavSpec, permissions: readonly string[]): boolean {
  return isGranted(item, permissions);
}

/** The Branding tab of Settings: the permission the tenant /theme endpoints enforce. */
export const BRANDING_GATE: RouteGate = { perm: "Permissions.Tenants.UpdateTheme" };

/** The API keys settings tab: the tenant's service accounts, which their own endpoints gate the same way. */
export const API_KEYS_GATE: RouteGate = { perm: "Permissions.ServiceAccounts.View" };

/**
 * The gate of the page at `to`: its menu item's. routes.tsx wraps each page in
 * RouteGuard with it, so a page opens exactly when its menu item shows.
 * Throws for a path without a menu item, so a typo fails at start-up.
 */
export function navGate(to: string): RouteGate {
  const item = [...topNavTop, ...topNavBottom, ...sections.flatMap((s) => s.items)].find((i) => i.to === to);
  if (!item) throw new Error(`No menu item for ${to}`);
  return { perm: item.perm, anyPerm: item.anyPerm };
}

/** Drop items the user can't access, then drop any section left empty. */
export function visibleSections(permissions: readonly string[]): NavSection[] {
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => isNavItemVisible(i, permissions)) }))
    .filter((s) => s.items.length > 0);
}

/** Filter a flat nav list (top/bottom) by permission. */
export function visibleItems(items: NavSpec[], permissions: readonly string[]): NavSpec[] {
  return items.filter((i) => isNavItemVisible(i, permissions));
}

/** Find the section whose items contain the given path (best prefix match). */
export function findSectionForPath(pathname: string): string | null {
  let bestId: string | null = null;
  let bestLen = 0;
  for (const s of sections) {
    for (const item of s.items) {
      if (
        (item.to === "/" && pathname === "/") ||
        (item.to !== "/" && pathname.startsWith(item.to))
      ) {
        if (item.to.length > bestLen) {
          bestLen = item.to.length;
          bestId = s.id;
        }
      }
    }
  }
  return bestId;
}
