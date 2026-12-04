import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { signOut as bffSignOut, submitSsoTwoFactor, useSession, type Me } from "@trislabcompany/framework-ui";
import { sessionStore } from "@/auth/session-store";
import {
  issueToken,
  selectTenant,
  switchTenant as switchTenantRequest,
  type SignInResponse,
  type TenantMembership,
} from "@/auth/api";
import { endImpersonation } from "@/api/identity";
import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
  type ImpersonationInfo,
  type LoginResult,
  type PendingSso,
} from "@/auth/auth-context";

// No token in the browser (D-46). framework-ui's SessionProvider reads the session through the dashboard's BFF: who
// the user is (/identity/me) and what they may do (/identity/permissions), the same session module-identity's pages
// read. This provider adds what the dashboard needs on top: the sign-in steps, the tenant choice and switch, the
// end of an impersonation, and the store the code outside React reads (session-store.ts).

function fullName(me: Me): string | undefined {
  return pickFirstNonEmpty([me.firstName, me.lastName].filter(Boolean).join(" "));
}

function pickFirstNonEmpty(...candidates: Array<string | null | undefined>): string | undefined {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c;
  }
  return undefined;
}

/** A pending choice of tenant, as the API answers it (a sign-in, or /bff/session after SSO). */
function tenantChoice(value: unknown): { selectionToken: string; tenants: TenantMembership[] } | null {
  if (typeof value !== "object" || value === null) return null;
  const answer = value as Partial<SignInResponse>;
  return answer.selectionToken ? { selectionToken: answer.selectionToken, tenants: answer.tenants ?? [] } : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const session = useSession();
  const { status, me, permissions, bff, refresh } = session;
  // A tenant chosen after a code, before /bff/session shows it (the code step answers it).
  const [choiceAfterCode, setChoiceAfterCode] = useState<PendingSso["tenantChoice"]>(null);

  // A product admin's account (root) never stays in the dashboard: the API signs it in only to the admin console,
  // and this is the second line.
  const isRoot = status === "signedIn" && me?.tenantId === "root";
  useEffect(() => {
    if (isRoot) void bffSignOut().finally(() => void refresh());
  }, [isRoot, refresh]);

  // The store the API client, the realtime hub and the SSE stream read follows the session.
  const signedIn = status === "signedIn" && me !== null && !isRoot;
  useEffect(() => {
    if (signedIn && me) {
      sessionStore.set({ userId: me.id, tenant: me.tenantId, impersonating: me.impersonation != null });
    } else if (status !== "loading") {
      sessionStore.clear();
    }
  }, [signedIn, me, status]);

  // A 401 anywhere (apiFetch, or framework-ui's client) clears the store: read the session again, which then says
  // signed out, and routing falls through to /login.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    wasSignedIn.current = signedIn;
  }, [signedIn]);
  useEffect(
    () =>
      sessionStore.subscribe(() => {
        if (!sessionStore.isSignedIn() && wasSignedIn.current) void refresh();
      }),
    [refresh],
  );

  // A new session: the previous user's or tenant's cached queries must not show in it.
  const started = useCallback(async () => {
    queryClient.clear();
    setChoiceAfterCode(null);
    await refresh();
  }, [queryClient, refresh]);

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
        setChoiceAfterCode(choice);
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

  // Signed out here at once, so a caller can go to /login right away; the BFF revokes the session in the API and
  // drops its cookie, and the session is read again.
  const logout = useCallback(async () => {
    sessionStore.clear();
    queryClient.clear();
    setChoiceAfterCode(null);
    await session.signOut().catch((error: unknown) => {
      console.warn("[auth] the BFF did not end the session.", error);
    });
  }, [queryClient, session]);

  const stopImpersonation = useCallback(async (): Promise<{ signedOut: boolean }> => {
    try {
      // The BFF ends the impersonation in the API and in its session: the impersonator's own session is back when this
      // app holds one, else the session is over (a product admin handed over from the admin console).
      const { restored } = await endImpersonation();
      if (!restored) {
        queryClient.clear();
        await session.signOut().catch(() => undefined);
        return { signedOut: true };
      }
      await started();
      return { signedOut: false };
    } catch {
      // Ending failed, or the impersonator is a product admin, whose session belongs to the admin console.
      await logout();
      return { signedOut: true };
    }
  }, [started, logout, queryClient, session]);

  const refreshPermissions = useCallback(() => refresh(), [refresh]);

  const pendingSso = useMemo<PendingSso | null>(() => {
    if (choiceAfterCode) return { twoFactorRequired: false, tenantChoice: choiceAfterCode };
    if (status !== "pending" || !bff) return null;
    return { twoFactorRequired: bff.twoFactorRequired, tenantChoice: tenantChoice(bff.tenantSelection) };
  }, [status, bff, choiceAfterCode]);

  const user = useMemo<AuthUser | null>(() => {
    if (!signedIn || !me) return null;
    return {
      id: me.id,
      tenant: me.tenantId,
      email: pickFirstNonEmpty(me.email),
      name: fullName(me),
      permissions: [...permissions],
    };
  }, [signedIn, me, permissions]);

  const impersonation = useMemo<ImpersonationInfo | null>(() => {
    const actor = signedIn ? me?.impersonation : null;
    if (!actor) return null;
    return {
      actorUserId: actor.actorUserId,
      actorTenant: actor.actorTenantId,
      actorName: pickFirstNonEmpty(actor.actorDisplayName),
    };
  }, [signedIn, me]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing: status === "loading",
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
    [user, status, impersonation, pendingSso, login, chooseTenant, completeSsoTwoFactor, switchTenant, logout, stopImpersonation, refreshPermissions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
