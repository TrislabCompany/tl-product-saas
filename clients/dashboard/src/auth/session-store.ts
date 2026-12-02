/**
 * Who is signed in, as the BFF and `GET /identity/me` said (D-46: no token in the browser). The session itself is the
 * BFF's httpOnly cookie, which no script reads; this holds only what the app shows and gates on, in memory, and a
 * reload asks `/bff/session` again (auth-provider.tsx). The code outside React (the API client, the realtime hub, the
 * SSE stream) reads it and subscribes to it.
 */
export type SessionInfo = {
  userId: string;
  tenant: string;
  /** True while a product admin or a tenant's admin impersonates this user. */
  impersonating: boolean;
};

type Listener = () => void;

let current: SessionInfo | null = null;
const listeners = new Set<Listener>();

function same(a: SessionInfo | null, b: SessionInfo | null): boolean {
  return a?.userId === b?.userId && a?.tenant === b?.tenant && a?.impersonating === b?.impersonating;
}

export const sessionStore = {
  get: (): SessionInfo | null => current,
  isSignedIn: (): boolean => current !== null,
  getTenant: (): string | null => current?.tenant ?? null,
  set(next: SessionInfo | null) {
    if (same(current, next)) return;
    current = next;
    for (const listener of listeners) listener();
  },
  clear() {
    sessionStore.set(null);
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
