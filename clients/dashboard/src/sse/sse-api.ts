import { apiFetch } from "@/lib/api-client";
import type { components } from "@/api/generated/schema";

export type SseTokenResponse = components["schemas"]["SseTokenResponse"];

export function issueSseToken() {
  return apiFetch<SseTokenResponse>("/api/v1/sse/token", { method: "POST" });
}
