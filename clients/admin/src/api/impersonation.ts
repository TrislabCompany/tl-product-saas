import { apiFetch } from "@/lib/api-client";
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

// Impersonation only reads and needs the user's approval (the framework's D-44 rule):
//   1. the operator requests access to one user, with a reason (`requestImpersonation`);
//   2. the user approves or denies it in the dashboard;
//   3. the operator starts the approved request once (`startImpersonation`). The API answers a short-lived,
//      read-only token, which no page holds: the console's BFF recognises the start and keeps the token in its
//      session, then `handOffImpersonation("dashboard")` (framework-ui) hands it to the dashboard's BFF with a
//      one-time code, so the browser lands on the dashboard as the user (D-46).
// The user can deny the request at any time, which also ends the impersonation it started.
//
// The admin never holds an impersonation session itself, so ending one from here is revoking its grant
// (`revokeImpersonationGrant` in impersonation-grants.ts).

// The API's types come from its OpenAPI document (src/api/generated/schema.d.ts, scripts/api-contract.mjs).

/** The request's status as the API computes it. */
export type ImpersonationRequestStatus = Schemas["ImpersonationRequestStatus"];
export type ImpersonationRequestDto = Schemas["ImpersonationRequestDto"];
export type RequestImpersonationInput = Schemas["RequestImpersonationCommand"];

/** Asks the user for access. A second open request for the same user is a 409. */
export function requestImpersonation(input: RequestImpersonationInput): Promise<ImpersonationRequestDto> {
  return apiFetch<ImpersonationRequestDto>(`/api/v1/identity/impersonation/requests`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** The caller's own requests, newest first. */
export function listSentImpersonationRequests(
  params: { status?: ImpersonationRequestStatus; take?: number } = {},
): Promise<ImpersonationRequestDto[]> {
  const q = new URLSearchParams();
  if (params.status) q.set("Status", params.status);
  q.set("Take", String(params.take ?? 100));
  return apiFetch<ImpersonationRequestDto[]>(`/api/v1/identity/impersonation/requests?${q.toString()}`);
}

export type ImpersonationResponse = Schemas["ImpersonationResponse"];

/**
 * Starts an approved request; each request starts once. `durationMinutes` is 1..60, and null lets the
 * server use its default. A request that isn't approved, or was denied meanwhile, is a 403.
 */
export function startImpersonation(input: {
  requestId: string;
  durationMinutes?: number;
}): Promise<void> {
  // The BFF keeps the token the API answers and gives the page none: there is nothing to read from the answer.
  return apiFetch<void>(`/api/v1/identity/impersonation/start`, {
    method: "POST",
    body: JSON.stringify({
      requestId: input.requestId,
      durationMinutes: input.durationMinutes ?? null,
    }),
  });
}
