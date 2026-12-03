import { ApiRequestError, apiFetch } from "@/lib/api-client";

/**
 * What `POST /token/issue` answers through the BFF. Users are global: the tenant the server opened (a product admin
 * always opens root; the BFF keeps the tokens in its session and leaves them out), or, for an account in several
 * tenants with no default, a tenant choice. The admin app is the product admins' console, so a choice means a
 * tenant account, which it turns away.
 */
export type SignInResponse = {
  tenant?: string | null;
  tenantSelectionRequired: boolean;
};

export function issueToken(input: {
  email: string;
  password: string;
  /** Authenticator (TOTP) code — sent only on the second step of a 2FA sign-in. */
  twoFactorCode?: string;
}) {
  return apiFetch<SignInResponse>("/api/v1/identity/token/issue", {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      ...(input.twoFactorCode ? { twoFactorCode: input.twoFactorCode } : {}),
    }),
    // The BFF names the app (X-Trislab-App: admin, from its Bff:App), never the page: the API keeps tenants'
    // accounts out of the console with it. No tenant header: a product admin always signs in to root.
    skipAuth: true,
  });
}

// Stable ProblemDetails `code`s the token endpoint sets for the second factor
// (the MessageKey IdentityService throws with). The detail text is localized
// under the request culture, so branch on the code, never on the prose.
const TWO_FACTOR_REQUIRED = "Identity.TwoFactorRequired";
const TWO_FACTOR_INVALID = "Identity.TwoFactorInvalid";

function problemCode(error: unknown): string | undefined {
  if (!(error instanceof ApiRequestError) || error.status !== 401) return undefined;
  const code = error.problem?.code;
  return typeof code === "string" ? code : undefined;
}

/** The password was right, but the account has 2FA on and no code was sent. */
/** Thrown when an account of another tenant than root signs in: the admin app is the operator console. */
export class OperatorOnlyError extends Error {
  constructor() {
    super("The admin app is for the operator only.");
    this.name = "OperatorOnlyError";
  }
}

export function isTwoFactorRequiredError(error: unknown): boolean {
  return problemCode(error) === TWO_FACTOR_REQUIRED;
}

/** The authenticator code was wrong or expired. */
export function isTwoFactorInvalidError(error: unknown): boolean {
  return problemCode(error) === TWO_FACTOR_INVALID;
}
