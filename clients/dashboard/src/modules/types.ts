import type { ComponentType } from "react";
import type { Catalog } from "@trislabcompany/framework-ui";

/** A menu item of a module. Its text is `labelKey` in the module's own `texts` (the `modules` namespace). */
export type ModuleNavItem = {
  to: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Permission required to see the item; the page's route is gated by the same one (see `ModuleRoute.gate`). */
  perm?: string;
  /** Visible only if the user holds at least one of these permissions. */
  anyPerm?: readonly string[];
};

/** A menu section of a module, with its items. */
export type ModuleNavSection = {
  id: string;
  captionKey: string;
  icon: React.ComponentType<{ className?: string }>;
  items: ModuleNavItem[];
};

/** A page of a module: opens behind the permission gate of the menu item at `gate`. */
export type ModulePage = {
  path: string;
  /** The `to` of the menu item whose permission guards the page. */
  gate: string;
  /** The route-only translation namespaces the page uses; they load with its chunk. */
  namespaces: readonly string[];
  load: () => Promise<{ default: ComponentType<unknown> }>;
};

/** A path that sends the visitor to another one. */
export type ModuleRedirect = { path: string; redirect: string };

export type ModuleRoute = ModulePage | ModuleRedirect;

type CatalogLoader = () => Promise<{ default: Catalog }>;

/**
 * What a module adds to the dashboard. One `module.ts` per folder of `src/modules/`, with a named export
 * `dashboardModule` of this shape; `scripts/generate-modules.py` collects them into `modules.g.ts`, so adding a module edits no shared file.
 */
export type DashboardModule = {
  /** Where the module's menu entries come after the others: lower first. A product's own modules use 1000 and up. */
  order: number;
  /** Menu texts, both languages, in the `modules` namespace. Keys are unique across modules: prefix with `nav.<module>`. */
  texts: { "en-US": Record<string, string>; "sl-SI": Record<string, string> };
  /** Items above the sections (next to Overview and My Files). */
  topNav: ModuleNavItem[];
  sections: ModuleNavSection[];
  routes: ModuleRoute[];
  /** The en-US catalogs of the module's pages, one lazy chunk each; its sl-SI files are found in src/locales/sl-SI. */
  catalogs: Record<string, CatalogLoader>;
  /** The sl-SI catalogs the module brings itself (from its package). */
  slCatalogs: Record<string, CatalogLoader>;
};
