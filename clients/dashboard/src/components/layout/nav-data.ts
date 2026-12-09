import {
  Activity,
  CreditCard,
  FolderOpen,
  FolderTree, // [module:Catalog]
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  MessageCircle, // [module:Chat]
  Package, // [module:Catalog]
  Contact, // [module:Parties]
  FileText, // [module:InvoiceDocuments]
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  Tags, // [module:Catalog]
  Ticket, // [module:Tickets]
  Trash2,
  Users,
  UsersRound,
  Wallet,
  Wifi,
} from "lucide-react";
import type { ParseKeys } from "i18next";
import { ALL_TRASH_PERMISSIONS } from "@/lib/trash-permissions";
import { isGranted, type RouteGate } from "@/auth/route-gate";

export type NavSpec = {
  to: string;
  /** `common` namespace key resolved at render time (labels localize live). */
  labelKey: ParseKeys<"common">;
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
  /** Section-level icon used as a fallback when the sidebar is
   *  collapsed and the section is rendered as a stack of item icons. */
  icon: React.ComponentType<{ className?: string }>;
  items: NavSpec[];
};

// Top-level items live OUTSIDE any section. Overview opens the app;
// Settings is account-scoped and lives at the very bottom.
export const topNavTop: NavSpec[] = [
  { to: "/", labelKey: "nav.overview", icon: LayoutDashboard },
  // Each gate mirrors the permission the page's primary list endpoint enforces
  // server-side (Chat → channels list, Files → /files/mine). Same convention
  // as trash-permissions.ts: if the endpoint's permission changes, mirror it.
  { to: "/chat", labelKey: "nav.chat", icon: MessageCircle, perm: "Permissions.Chat.Channels.View" }, // [module:Chat]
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
  // [module:Catalog:begin]
  {
    id: "catalog",
    captionKey: "nav.section.catalog",
    icon: Package,
    items: [
      { to: "/catalog/products", labelKey: "nav.products", icon: Package, perm: "Permissions.Catalog.Products.View" },
      { to: "/catalog/brands", labelKey: "nav.brands", icon: Tags, perm: "Permissions.Catalog.Brands.View" },
      { to: "/catalog/categories", labelKey: "nav.categories", icon: FolderTree, perm: "Permissions.Catalog.Categories.View" },
    ],
  },
  // [module:Catalog:end]
  // [module:Tickets:begin]
  {
    id: "helpdesk",
    captionKey: "nav.section.helpdesk",
    icon: Ticket,
    items: [
      { to: "/tickets", labelKey: "nav.tickets", icon: Ticket, perm: "Permissions.Tickets.View" },
    ],
  },
  // [module:Tickets:end]
  // [module:Parties:begin]
  {
    id: "parties",
    captionKey: "nav.section.parties",
    icon: Contact,
    items: [
      { to: "/parties", labelKey: "nav.parties", icon: Contact, perm: "Permissions.Parties.Parties.View" },
    ],
  },
  // [module:Parties:end]
  // [module:InvoiceDocuments:begin]
  {
    id: "invoicing",
    captionKey: "nav.section.invoicing",
    icon: FileText,
    items: [
      { to: "/invoicing", labelKey: "nav.invoicing", icon: FileText, perm: "Permissions.InvoiceDocuments.Documents.View" },
    ],
  },
  // [module:InvoiceDocuments:end]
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
      // module-identity's pages, like the three above (D-46): every session of the tenant, and whether its members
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
