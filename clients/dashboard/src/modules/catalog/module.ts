import { FolderTree, Package, Tags } from "lucide-react";
import { page } from "../page";
import type { DashboardModule } from "../types";

// What the Catalog sample adds to the dashboard: its menu section, its pages and their texts.
export const dashboardModule = {
  order: 10,
  texts: {
    "en-US": {
      "nav.section.catalog": "Catalog",
      "nav.products": "Products",
      "nav.brands": "Brands",
      "nav.categories": "Categories",
    },
    "sl-SI": {
      "nav.section.catalog": "Katalog",
      "nav.products": "Izdelki",
      "nav.brands": "Blagovne znamke",
      "nav.categories": "Kategorije",
    },
  },
  topNav: [],
  sections: [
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
  ],
  routes: [
    { path: "catalog", redirect: "/catalog/brands" },
    { path: "catalog/brands", gate: "/catalog/brands", namespaces: ["catalog"], load: page(() => import("@/pages/catalog/brands"), "BrandsPage") },
    { path: "catalog/categories", gate: "/catalog/categories", namespaces: ["catalog"], load: page(() => import("@/pages/catalog/categories"), "CategoriesPage") },
    { path: "catalog/products", gate: "/catalog/products", namespaces: ["catalog"], load: page(() => import("@/pages/catalog/products"), "ProductsPage") },
    {
      path: "catalog/products/:productId",
      gate: "/catalog/products",
      namespaces: ["catalog", "files"],
      load: page(() => import("@/pages/catalog/product-detail"), "ProductDetailPage"),
    },
  ],
  catalogs: { catalog: () => import("@/locales/en-US/catalog.json") },
  slCatalogs: {},
} satisfies DashboardModule;
