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
  reason?: string;
  [key: string]: unknown;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly problem?: ApiError;

  constructor(status: number, message: string, problem?: ApiError) {
    super(message);
    this.status = status;
    this.problem = problem;
  }
}

/**
 * Build a user-facing message from an error. When the server includes specific
 * reasons in the ProblemDetails `errors` extension (validation failures,
 * Identity errors like "Email is already taken"), those are shown — they tell
 * the user what to fix. Otherwise falls back to detail / title / message.
 */
export function describeError(err: unknown): string {
  if (err instanceof ApiRequestError) {
    const raw = err.problem?.errors;
    const details = Array.isArray(raw)
      ? raw.filter((e): e is string => typeof e === "string")
      : raw && typeof raw === "object"
        ? Object.values(raw)
            .flat()
            .filter((e): e is string => typeof e === "string")
        : [];
    if (details.length > 0) return details.join(" ");
    return err.problem?.detail ?? err.problem?.title ?? err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

type RequestInitEx = RequestInit & {
  /** An anonymous call (sign-in, password reset): its 401 is the answer, not the end of a session. */
  skipAuth?: boolean;
  timeoutMs?: number;
  /** Sees the final response before the body is read, e.g. to capture an ETag. */
  onResponse?: (response: Response) => void;
};

const DEFAULT_TIMEOUT_MS = 30_000;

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

function mergeSignal(userSignal: AbortSignal | null | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeoutSignal;
  // If the caller already passed a signal, link both — abort fires on whichever wins.
  return AbortSignal.any([userSignal, timeoutSignal]);
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInitEx = {},
): Promise<T> {
  const { skipAuth, headers, timeoutMs, signal, onResponse, ...rest } = init;
  const effectiveTimeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body && typeof rest.body === "string") {
    mergedHeaders.set("Content-Type", "application/json");
  }

  // Unsafe calls need it (the BFF refuses them without), and a safe one is no worse for it.
  mergedHeaders.set(CSRF_HEADER, "1");

  // No tenant header by default: the session's token names root. A call that looks into a customer's tenant sets
  // its own `tenant` header, which the BFF passes on (read-only for a product admin, D-44).

  // Tell the backend which culture to localize responses in. The active UI
  // locale drives it; the backend resolution chain still falls through to its
  // own default for anything unsupported.
  if (!mergedHeaders.has("Accept-Language")) {
    mergedHeaders.set("Accept-Language", i18n.resolvedLanguage || "en-US");
  }

  const response = await fetch(`${env.apiBase}${path}`, {
    ...rest,
    headers: mergedHeaders,
    credentials: "same-origin",
    signal: mergeSignal(signal, effectiveTimeout),
  });

  // The BFF refreshes the tokens itself: a 401 on a signed-in call means the session is over (signed out elsewhere,
  // revoked, expired). Forget it, so routing falls through to /login.
  if (response.status === 401 && !skipAuth) {
    sessionStore.clear();
  }

  onResponse?.(response);

  if (!response.ok) {
    const problem = await parseError(response);
    throw new ApiRequestError(
      response.status,
      problem?.title ?? problem?.detail ?? response.statusText,
      problem,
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
