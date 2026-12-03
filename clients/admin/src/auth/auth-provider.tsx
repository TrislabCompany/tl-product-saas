import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getBffSession, signOut, submitSsoTwoFactor } from "@trislabcompany/framework-ui";
import { sessionStore } from "@/auth/session-store";
import { issueToken, OperatorOnlyError } from "@/auth/api";
import { getMe, getMyPermissions, type MeDto } from "@/api/users";
import { AuthContext, type AuthContextValue, type AuthUser } from "@/auth/auth-context";

// No token in the browser (D-46): the console's web app, its BFF, keeps the tokens in its session and gives the
// browser an httpOnly cookie. Who the user is comes from /api/v1/identity/me and what they may do from
// /api/v1/identity/permissions, read at start and after every sign-in.

function nonEmpty(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

type Signed = { me: MeDto; permissions: string[] };

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [signed, setSigned] = useState<Signed | null>(null);
  // A single sign-on that came back and waits for the account's authenticator code (`/bff/session`).
  const [ssoCodePending, setSsoCodePending] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  // The latest load wins: a sign-in while the start's load is still running must not be overwritten by it.
  const loadId = useRef(0);

  const forget = useCallback(() => {
    loadId.current++;
    sessionStore.clear();
    setSigned(null);
    setSsoCodePending(false);
    queryClient.clear();
  }, [queryClient]);

  // Reads who the session is. Only a product admin, a member of root, stays: the API signs anyone else in only to
  // the dashboard, and this check is the second line.
  const load = useCallback(async (): Promise<void> => {
    const id = ++loadId.current;
    // Without its permissions the user is still signed in: the gated parts stay hidden until the next read.
    const [me, permissions] = await Promise.all([getMe(), getMyPermissions().catch(() => [] as string[])]);
    if (id !== loadId.current) return;
    if (me.tenantId !== "root") {
      forget();
      await signOut().catch(() => undefined);
      throw new OperatorOnlyError();
    }
    sessionStore.set({ userId: me.id, tenant: me.tenantId });
    setSigned({ me, permissions });
  }, [forget]);

  // At start: is there a session, or a single sign-on waiting for a code?
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const session = await getBffSession();
        if (cancelled) return;
        if (session.isSignedIn) {
          await load();
        } else if (session.twoFactorRequired) {
          setSsoCodePending(true);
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

  // A new session: the previous user's cached queries must not show in it.
  const started = useCallback(async () => {
    queryClient.clear();
    setSsoCodePending(false);
    await load();
  }, [queryClient, load]);

  const login = useCallback(
    async (input: { email: string; password: string; twoFactorCode?: string }) => {
      const response = await issueToken(input);
      // A tenant choice is an account of several tenants, never a product admin's (they are in root only).
      if (response.tenantSelectionRequired) {
        throw new OperatorOnlyError();
      }
      await started();
    },
    [started],
  );

  const completeSsoTwoFactor = useCallback(
    async (code: string) => {
      const result = await submitSsoTwoFactor(code);
      if (!result.isSignedIn) {
        // Only an account of several tenants is asked for one: not a product admin.
        forget();
        await signOut().catch(() => undefined);
        throw new OperatorOnlyError();
      }
      await started();
    },
    [started, forget],
  );

  // Signed out here at once, so a caller can go to /login right away; then the BFF revokes the session in the API
  // and drops its cookie. Should that call fail, the cookie's session still ends with its refresh token.
  const logout = useCallback(async () => {
    forget();
    await signOut().catch((error: unknown) => {
      console.warn("[auth] the BFF did not end the session.", error);
    });
  }, [forget]);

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
    const name = nonEmpty([me.firstName, me.lastName].filter(Boolean).join(" "));
    return { id: me.id, tenant: me.tenantId, email: nonEmpty(me.email), name, permissions };
  }, [signed]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      // Read together with the user: a signed-in user always has them.
      permissionsHydrated: true,
      ssoCodePending,
      login,
      completeSsoTwoFactor,
      logout,
      refreshPermissions,
    }),
    [user, isInitializing, ssoCodePending, login, completeSsoTwoFactor, logout, refreshPermissions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
