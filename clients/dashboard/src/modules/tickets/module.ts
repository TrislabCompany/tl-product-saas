import { Ticket } from "lucide-react";
import { page } from "../page";
import type { DashboardModule } from "../types";

// What the Tickets sample adds to the dashboard: its menu section, its pages and their texts.
export const dashboardModule = {
  order: 20,
  texts: {
    "en-US": { "nav.section.helpdesk": "Helpdesk", "nav.tickets": "Tickets" },
    "sl-SI": { "nav.section.helpdesk": "Podpora", "nav.tickets": "Zahtevki" },
  },
  topNav: [],
  sections: [
    {
      id: "helpdesk",
      captionKey: "nav.section.helpdesk",
      icon: Ticket,
      items: [{ to: "/tickets", labelKey: "nav.tickets", icon: Ticket, perm: "Permissions.Tickets.View" }],
    },
  ],
  routes: [
    { path: "tickets", gate: "/tickets", namespaces: ["tickets"], load: page(() => import("@/pages/tickets/tickets"), "TicketsPage") },
    { path: "tickets/:ticketId", gate: "/tickets", namespaces: ["tickets"], load: page(() => import("@/pages/tickets/ticket-detail"), "TicketDetailPage") },
  ],
  catalogs: { tickets: () => import("@/locales/en-US/tickets.json") },
  slCatalogs: {},
} satisfies DashboardModule;
