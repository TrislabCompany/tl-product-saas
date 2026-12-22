import { FileText } from "lucide-react";
import { page } from "../page";
import type { DashboardModule } from "../types";

// What InvoiceDocuments adds to the dashboard: its menu section, its page and their texts.
export const dashboardModule = {
  order: 40,
  texts: {
    "en-US": { "nav.section.invoicing": "Invoicing", "nav.invoicing": "Invoices and quotes" },
    "sl-SI": { "nav.section.invoicing": "Obračun", "nav.invoicing": "Računi in ponudbe" },
  },
  topNav: [],
  sections: [
    {
      id: "invoicing",
      captionKey: "nav.section.invoicing",
      icon: FileText,
      items: [{ to: "/invoicing", labelKey: "nav.invoicing", icon: FileText, perm: "Permissions.InvoiceDocuments.Documents.View" }],
    },
  ],
  routes: [
    {
      path: "invoicing",
      gate: "/invoicing",
      namespaces: ["invoiceDocuments"],
      load: page(() => import("@/pages/invoice-documents/invoice-documents"), "InvoiceDocumentsPage"),
    },
  ],
  catalogs: { invoiceDocuments: () => import("@/locales/en-US/invoiceDocuments.json") },
  slCatalogs: {},
} satisfies DashboardModule;
