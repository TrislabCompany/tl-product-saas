// The app's one way to the API: through its web app, the BFF, on this origin (D-46). The BFF holds the tokens in its
// session and the browser only its httpOnly cookie, which the browser sends by itself; no script reads, stores or
// sends a token. Every call carries X-CSRF, which a cross-site form can't set, so the BFF refuses a forged unsafe one.
import { CSRF_HEADER } from "@trislabcompany/framework-ui";
import { env } from "@/env";
import i18n from "@/i18n";
import { sessionStore } from "@/auth/session-store";

export type ApiError = {
  status: number;
  title?: string;
  detail?: string;
  // FluentValidation errors arrive keyed by field (Record); CustomException
  // (e.g. Identity registration failures) sends a flat string[]. Handle both.
  errors?: Record<string, string[]> | string[];
  // Stable, culture-independent error key (the server's MessageKey) — present
  // whenever the thrown exception carried one. `detail` is localized prose, so
  // branch on this, never on the text.
  code?: string;
  reason?: string;
  // Allow any other ProblemDetails extensions through.
  [key: string]: unknown;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly problem?: ApiError;
  /** Whether the session was an impersonation when the call failed (isImpersonationRevokedError). */
  readonly wasImpersonating: boolean;

  constructor(status: number, message: string, problem?: ApiError, wasImpersonating = false) {
    super(message);
    this.status = status;
    this.problem = problem;
    this.wasImpersonating = wasImpersonating;
  }
}

/** The deactivated-tenant guard's error key (MultitenancyModule). */
const TENANT_DEACTIVATED_CODE = "Multitenancy.TenantDeactivated";

/**
 * True when an error is the API's deactivated-tenant 403. The guard
 * (MultitenancyModule) rejects *every* request once a tenant is switched off, so
 * this can surface from any query/mutation while a user is mid-session. We match
 * the ProblemDetails `code` — the server's MessageKey — because `detail` is
 * localized under the request's Accept-Language and matching prose would only
 * work for English readers. A global query/mutation error hook uses this to
 * route the user to the dedicated `/tenant-deactivated` page rather than leaving
 * the dead 403 banner stuck under a half-loaded surface.
 */
export function isTenantDeactivatedError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError) || error.status !== 403) return false;
  return error.problem?.code === TENANT_DEACTIVATED_CODE;
}

/**
 * True when an error is a 401 of an *impersonation* session: the user took the approval back, or the impersonation
 * ended. The body says nothing in Production, so the shape decides: a 401 while the session was an impersonation.
 * A global query/mutation error hook (query-client.ts) routes it to the /impersonation-ended page instead of leaving a
 * dead error banner under a half-loaded dashboard, as isTenantDeactivatedError does.
 */
export function isImpersonationRevokedError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError) || error.status !== 401) return false;
  return error.wasImpersonating;
}

type RequestInitEx = RequestInit & {
  /** An anonymous call (sign-in, password reset): its 401 is the answer, not the end of a session. */
  skipAuth?: boolean;
  /**
   * Per-request timeout in milliseconds. Browser fetch has no default timeout
   * so a permanently stalled request would hang React Query's promise forever.
   * Defaults to 30s; callers wiring long-poll surfaces (search streams, file
   * uploads) should override this explicitly.
   */
  timeoutMs?: number;
  /**
   * Called with the final response before its body is read, so a caller can pick up a
   * response header `apiFetch` does not model — the `ETag` on `GET /identity/profile`,
   * which a later `PUT` echoes back in `If-Match`. Runs for error responses too, and
   * must not throw.
   */
  onResponse?: (response: Response) => void;
};

const DEFAULT_TIMEOUT_MS = 30_000;

function withTimeout(
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal | null,
): { init: RequestInit; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), timeoutMs);
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  return {
    init: { ...init, signal: controller.signal },
    cleanup: () => {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

async function parseError(response: Response): Promise<ApiError | undefined> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) {
    return undefined;
  }
  try {
    return (await response.json()) as ApiError;
  } catch {
    return undefined;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInitEx = {},
): Promise<T> {
  const { skipAuth, headers, timeoutMs = DEFAULT_TIMEOUT_MS, signal, onResponse, ...rest } = init;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body && typeof rest.body === "string") {
    mergedHeaders.set("Content-Type", "application/json");
  }

  // Unsafe calls need it (the BFF refuses them without), and a safe one is no worse for it.
  mergedHeaders.set(CSRF_HEADER, "1");

  // Tell the backend which culture to localize responses in. The active UI
  // locale drives it; the backend resolution chain still falls through to its
  // own default for anything unsupported.
  if (!mergedHeaders.has("Accept-Language")) {
    mergedHeaders.set("Accept-Language", i18n.resolvedLanguage || "en-US");
  }

  const url = `${env.apiBase}${path}`;
  const wasImpersonating = sessionStore.get()?.impersonating ?? false;
  const timer = withTimeout({ ...rest, headers: mergedHeaders, credentials: "same-origin" }, timeoutMs, signal);
  let response: Response;
  try {
    response = await fetch(url, timer.init);
  } finally {
    timer.cleanup();
  }

  // The BFF refreshes the tokens itself: a 401 on a signed-in call means the session is over (signed out elsewhere,
  // revoked, expired). Forget it, so routing falls through to /login. An impersonation's 401 goes to its own page
  // first (isImpersonationRevokedError), whose "Back to sign in" signs out.
  if (response.status === 401 && !skipAuth && !wasImpersonating) {
    sessionStore.clear();
  }

  onResponse?.(response);

  if (!response.ok) {
    const problem = await parseError(response);
    throw new ApiRequestError(
      response.status,
      problem?.title ?? problem?.detail ?? response.statusText,
      problem,
      wasImpersonating,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
