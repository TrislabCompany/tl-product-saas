import type { ComponentType } from "react";
import { Contact } from "lucide-react";
import { PARTIES_ROUTES, partiesTranslations, type PartiesRouteId } from "@trislabcompany/module-parties";
import type { DashboardModule, ModulePage } from "../types";

// module-parties' pages (the register of the tenant's people and organizations), loaded with their texts like the
// identity pages.
function partiesPage(path: string, id: PartiesRouteId): ModulePage {
  const route = PARTIES_ROUTES.find((r) => r.id === id);
  if (!route) throw new Error(`module-parties has no page ${id}`);
  return {
    path,
    gate: "/parties",
    namespaces: route.namespaces,
    load: async () => ({ default: (await route.load()).default as unknown as ComponentType<unknown> }),
  };
}

// What the Parties module adds to the dashboard: its menu section, its pages and their texts.
export const dashboardModule = {
  order: 30,
  texts: {
    "en-US": { "nav.section.parties": "Contacts", "nav.parties": "Contacts" },
    "sl-SI": { "nav.section.parties": "Stiki", "nav.parties": "Stiki" },
  },
  topNav: [],
  sections: [
    {
      id: "parties",
      captionKey: "nav.section.parties",
      icon: Contact,
      items: [{ to: "/parties", labelKey: "nav.parties", icon: Contact, perm: "Permissions.Parties.Parties.View" }],
    },
  ],
  routes: [partiesPage("parties", "parties"), partiesPage("parties/:partyId", "party")],
  // module-parties' namespace `parties`, cached like the app's.
  catalogs: { ...partiesTranslations["en-US"] },
  slCatalogs: { ...partiesTranslations["sl-SI"] },
} satisfies DashboardModule;
