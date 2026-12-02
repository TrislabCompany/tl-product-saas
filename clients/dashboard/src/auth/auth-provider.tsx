import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getBffSession, signOut, submitSsoTwoFactor } from "@trislabcompany/framework-ui";
import { sessionStore } from "@/auth/session-store";
import {
  issueToken,
  selectTenant,
  switchTenant as switchTenantRequest,
  type SignInResponse,
  type TenantMembership,
} from "@/auth/api";
import { endImpersonation, getMe, getMyPermissions, type MeDto } from "@/api/identity";
import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
  type ImpersonationInfo,
  type LoginResult,
  type PendingSso,
} from "@/auth/auth-context";

// No token in the browser (D-46): the app's web app, its BFF, keeps the tokens in its session and gives the browser
// an httpOnly cookie. Who the user is comes from /api/v1/identity/me and what they may do from
// /api/v1/identity/permissions, read at start, after every sign-in, tenant choice or switch, and again on the
// realtime event UserInfoChanged.

// The name shown for the user: the full name, or nothing, so the topbar falls back to the e-mail.
function fullName(me: MeDto): string | undefined {
  return pickFirstNonEmpty([me.firstName, me.lastName].filter(Boolean).join(" "));
}

function pickFirstNonEmpty(...candidates: Array<string | null | undefined>): string | undefined {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c;
  }
  return undefined;
}

type Signed = { me: MeDto; permissions: string[] };

/** A pending choice of tenant, as the API answers it (a sign-in, or /bff/session after SSO). */
function tenantChoice(value: unknown): { selectionToken: string; tenants: TenantMembership[] } | null {
  if (typeof value !== "object" || value === null) return null;
  const answer = value as Partial<SignInResponse>;
  return answer.selectionToken ? { selectionToken: answer.selectionToken, tenants: answer.tenants ?? [] } : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [signed, setSigned] = useState<Signed | null>(null);
  const [pendingSso, setPendingSso] = useState<PendingSso | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  // The latest load wins: a sign-in while the start's load is still running must not be overwritten by it.
  const loadId = useRef(0);

  // Reads who the session is. A root account never stays in the dashboard: the API signs it in only to the admin
  // console, and this check is the second line.
  const load = useCallback(async (): Promise<Signed | null> => {
    const id = ++loadId.current;
    // Without its permissions the user is still signed in: the gated parts stay hidden until the next read.
    const [me, permissions] = await Promise.all([getMe(), getMyPermissions().catch(() => [] as string[])]);
    if (id !== loadId.current) return null;
    if (me.tenantId === "root") {
      await signOut().catch(() => undefined);
      sessionStore.clear();
      setSigned(null);
      throw new Error("Product admin accounts use the admin console. Sign in there instead.");
    }
    const next = { me, permissions };
    sessionStore.set({ userId: me.id, tenant: me.tenantId, impersonating: me.impersonation != null });
    setSigned(next);
    return next;
  }, []);

  // At start: is there a session, or an SSO sign-in waiting for a code or a tenant?
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const session = await getBffSession();
        if (cancelled) return;
        if (session.isSignedIn) {
          await load();
        } else if (session.twoFactorRequired || session.tenantSelection) {
          setPendingSso({ twoFactorRequired: session.twoFactorRequired, tenantChoice: tenantChoice(session.tenantSelection) });
        }
      } catch {
        // No answer, or a session the API no longer takes: signed out, and routing falls through to /login.
        sessionStore.clear();
      } finally {
        if (!cancelled) setIsInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  // A 401 anywhere ends the session (api-client.ts clears the store): show the signed-out app.
  useEffect(
    () =>
      sessionStore.subscribe(() => {
        if (!sessionStore.isSignedIn()) setSigned(null);
      }),
    [],
  );

  // A new session: the previous user's or tenant's cached queries must not show in it.
  const started = useCallback(async () => {
    queryClient.clear();
    setPendingSso(null);
    await load();
  }, [queryClient, load]);

  const login = useCallback(
    async (input: { email: string; password: string; tenant?: string; twoFactorCode?: string }): Promise<LoginResult> => {
      const response = await issueToken(input);
      const choice = response.tenantSelectionRequired ? tenantChoice(response) : null;
      if (choice) {
        return { status: "selectTenant", ...choice };
      }
      await started();
      return { status: "signedIn" };
    },
    [started],
  );

  const chooseTenant = useCallback(
    async (input: { selectionToken: string; tenant: string; setDefault: boolean }) => {
      await selectTenant(input);
      await started();
    },
    [started],
  );

  const completeSsoTwoFactor = useCallback(
    async (code: string): Promise<LoginResult> => {
      const result = await submitSsoTwoFactor(code);
      if (result.isSignedIn) {
        await started();
        return { status: "signedIn" };
      }
      const choice = tenantChoice(result.tenantSelection);
      if (choice) {
        setPendingSso({ twoFactorRequired: false, tenantChoice: choice });
        return { status: "selectTenant", ...choice };
      }
      throw new Error("The single sign-on ended without a session.");
    },
    [started],
  );

  const switchTenant = useCallback(
    async (input: { tenant: string; setDefault: boolean }) => {
      await switchTenantRequest(input);
      await started();
    },
    [started],
  );

  // Signed out here at once, so a caller can go to /login right away; then the BFF revokes the session in the API
  // and drops its cookie. Should that call fail, the cookie's session still ends with its refresh token.
  const logout = useCallback(async () => {
    loadId.current++;
    sessionStore.clear();
    setSigned(null);
    setPendingSso(null);
    queryClient.clear();
    await signOut().catch((error: unknown) => {
      console.warn("[auth] the BFF did not end the session.", error);
    });
  }, [queryClient]);

  const stopImpersonation = useCallback(async (): Promise<{ signedOut: boolean }> => {
    try {
      // A token route of the BFF: the session becomes the impersonator's own again.
      await endImpersonation();
      await started();
      return { signedOut: false };
    } catch {
      // Ending failed, or the impersonator is a product admin, whose session belongs to the admin console.
      await logout();
      return { signedOut: true };
    }
  }, [started, logout]);

  const refreshPermissions = useCallback(async () => {
    try {
      await load();
    } catch {
      /* swallow: gated UI stays as it was until the next successful read */
    }
  }, [load]);

  const user = useMemo<AuthUser | null>(() => {
    if (!signed) return null;
    const { me, permissions } = signed;
    return { id: me.id, tenant: me.tenantId, email: pickFirstNonEmpty(me.email), name: fullName(me), permissions };
  }, [signed]);

  const impersonation = useMemo<ImpersonationInfo | null>(() => {
    const actor = signed?.me.impersonation;
    if (!actor) return null;
    return {
      actorUserId: actor.actorUserId,
      actorTenant: actor.actorTenantId,
      actorName: pickFirstNonEmpty(actor.actorDisplayName),
    };
  }, [signed]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      // Read together with the user: a signed-in user always has them.
      permissionsHydrated: true,
      impersonation,
      pendingSso,
      login,
      chooseTenant,
      completeSsoTwoFactor,
      switchTenant,
      logout,
      stopImpersonation,
      refreshPermissions,
    }),
    [user, isInitializing, impersonation, pendingSso, login, chooseTenant, completeSsoTwoFactor, switchTenant, logout, stopImpersonation, refreshPermissions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
