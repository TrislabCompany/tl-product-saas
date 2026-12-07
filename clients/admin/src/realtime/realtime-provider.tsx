import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { HubConnection } from "@microsoft/signalr";
import { env } from "@/env";
import { CSRF_HEADER } from "@trislabcompany/framework-ui";
import { sessionStore } from "@/auth/session-store";
import { RealtimeContext, type RealtimeContextValue, type RealtimeStatus } from "@/realtime/realtime-context";

// SignalR is about 25 KB gzip. It's imported on first connect, so the sign-in page and the
// initial bundle don't carry it. Same approach as the dashboard's provider.
type SignalRModule = typeof import("@microsoft/signalr");
let signalRPromise: Promise<SignalRModule> | null = null;
function loadSignalR(): Promise<SignalRModule> {
  if (!signalRPromise) signalRPromise = import("@microsoft/signalr");
  return signalRPromise;
}

type Listener = (payload: unknown) => void;

/**
 * RealtimeProvider — single shared SignalR connection to /api/v1/realtime/hub, on this origin: the browser sends the
 * BFF's cookie and the BFF adds the session's token (D-46). Reconnect with backoff [2s, 5s, 10s, 30s].
 * Admin only wires NotificationCreated today; the dashboard's variant subscribes
 * to chat events too. Re-runs on every change of the session, so a sign-in or sign-out
 * cleanly tears down and rebuilds.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  const connectionRef = useRef<HubConnection | null>(null);
  const listenersRef = useRef<Map<string, Set<Listener>>>(new Map());
  const stoppedRef = useRef(false);
  const [tokenEpoch, setTokenEpoch] = useState(0);

  useEffect(() => sessionStore.subscribe(() => setTokenEpoch((n) => n + 1)), []);

  useEffect(() => {
    stoppedRef.current = false;
    const backoffs = [0, 2_000, 5_000, 10_000, 30_000];

    const buildConnection = async () => {
      const sr = await loadSignalR();
      const url = `${env.apiBase || ""}/api/v1/realtime/hub`;
      return new sr.HubConnectionBuilder()
        .withUrl(url, {
          // The BFF refuses an unsafe request (the negotiate POST, long-polling sends) without X-CSRF.
          headers: { [CSRF_HEADER]: "1" },
          transport:
            sr.HttpTransportType.WebSockets |
            sr.HttpTransportType.ServerSentEvents |
            sr.HttpTransportType.LongPolling,
        })
        // SignalR's automatic reconnect re-negotiates internally, bypassing connect()'s
        // session guard. Signed out, every reconnect would fire a negotiate the API 401s and logs,
        // so stop retrying then; the session's next start rebuilds the connection.
        .withAutomaticReconnect({
          nextRetryDelayInMilliseconds: (ctx) =>
            sessionStore.isSignedIn()
              ? (backoffs.slice(1)[ctx.previousRetryCount] ?? null)
              : null,
        })
        .configureLogging(sr.LogLevel.Warning)
        .build();
    };

    const wireListeners = (conn: HubConnection) => {
      const events = new Set<string>();
      const sink = (name: string) => (payload: unknown) => {
        const list = listenersRef.current.get(name);
        if (list) for (const fn of list) fn(payload);
      };
      const wire = (name: string) => {
        if (events.has(name)) return;
        events.add(name);
        conn.on(name, sink(name));
      };
      // Pre-register every event admin cares about so late subscribers don't
      // miss the first payload.
      for (const event of ["NotificationCreated", "UserInfoChanged"]) {
        wire(event);
      }
    };

    const connect = async () => {
      if (stoppedRef.current) return;
      if (!sessionStore.isSignedIn()) {
        setStatus("idle");
        return;
      }
      setStatus("connecting");
      const conn = await buildConnection();
      // Torn down while the SignalR chunk was loading: don't open a socket we'd have to stop.
      if (stoppedRef.current) return;
      connectionRef.current = conn;
      wireListeners(conn);

      conn.onreconnecting(() => setStatus("reconnecting"));
      conn.onreconnected(() => setStatus("connected"));
      conn.onclose(async () => {
        if (stoppedRef.current) return;
        setStatus("error");
        await new Promise((r) => setTimeout(r, 5_000));
        if (!stoppedRef.current) void connect();
      });

      try {
        await conn.start();
        setStatus("connected");
      } catch {
        setStatus("error");
        await new Promise((r) => setTimeout(r, 5_000));
        if (!stoppedRef.current) void connect();
      }
    };

    void connect();

    return () => {
      stoppedRef.current = true;
      const conn = connectionRef.current;
      connectionRef.current = null;
      // HubConnectionState is a string enum; comparing the literal avoids importing the
      // lazy-loaded module here.
      if (conn && (conn.state as string) !== "Disconnected") {
        void conn.stop();
      }
      setStatus("idle");
    };
  }, [tokenEpoch]);

  const on = useCallback(<T,>(event: string, handler: (payload: T) => void) => {
    let bucket = listenersRef.current.get(event);
    if (!bucket) {
      bucket = new Set();
      listenersRef.current.set(event, bucket);
    }
    const cast = handler as unknown as Listener;
    bucket.add(cast);
    return () => {
      bucket?.delete(cast);
    };
  }, []);

  const value = useMemo<RealtimeContextValue>(() => ({ status, on }), [status, on]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
