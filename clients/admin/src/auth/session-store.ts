/**
 * Who is signed in, as the BFF and `GET /identity/me` said (D-46: no token in the browser). The session itself is the
 * BFF's httpOnly cookie, which no script reads; this holds only what the app shows and gates on, in memory, and a
 * reload asks `/bff/session` again (auth-provider.tsx). The code outside React (the API client, the realtime hub)
 * reads it and subscribes to it.
 */
export type SessionInfo = {
  userId: string;
  tenant: string;
};

type Listener = () => void;

let current: SessionInfo | null = null;
const listeners = new Set<Listener>();

export const sessionStore = {
  get: (): SessionInfo | null => current,
  isSignedIn: (): boolean => current !== null,
  set(next: SessionInfo | null) {
    if (current?.userId === next?.userId && current?.tenant === next?.tenant) return;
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
