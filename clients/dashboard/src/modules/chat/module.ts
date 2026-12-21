import { MessageCircle } from "lucide-react";
import { page } from "../page";
import type { DashboardModule } from "../types";

// What the Chat sample adds to the dashboard: its menu item, its page and their texts.
export const dashboardModule = {
  order: 5,
  texts: {
    "en-US": { "nav.chat": "Chat" },
    "sl-SI": { "nav.chat": "Klepet" },
  },
  // The gate mirrors the permission the page's primary list endpoint enforces server-side (the channels list).
  topNav: [{ to: "/chat", labelKey: "nav.chat", icon: MessageCircle, perm: "Permissions.Chat.Channels.View" }],
  sections: [],
  routes: [
    { path: "chat", gate: "/chat", namespaces: ["chat"], load: page(() => import("@/pages/chat/chat-page"), "ChatPage") },
    { path: "chat/:channelId", gate: "/chat", namespaces: ["chat"], load: page(() => import("@/pages/chat/chat-page"), "ChatPage") },
  ],
  catalogs: { chat: () => import("@/locales/en-US/chat.json") },
  slCatalogs: {},
} satisfies DashboardModule;
