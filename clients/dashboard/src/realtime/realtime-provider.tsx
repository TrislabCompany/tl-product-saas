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

// SignalR is the heaviest single dep in the main shell (~37 KB gzip).
// We import it dynamically inside the connect() flow so the bundle is
// pulled lazily only when an authenticated session actually opens the
// hub — pages without a realtime consumer (settings/files/health/auth)
// never download it.
type SignalRModule = typeof import("@microsoft/signalr");
let signalRPromise: Promise<SignalRModule> | null = null;
function loadSignalR(): Promise<SignalRModule> {
  if (!signalRPromise) signalRPromise = import("@microsoft/signalr");
  return signalRPromise;
}

type Listener = (payload: unknown) => void;

/**
 * Opens a single shared SignalR connection to /api/v1/realtime/hub, on this origin: the browser sends the BFF's
 * cookie and the BFF adds the session's token (D-46), so no token is in the page. Reconnect with backoff [2s, 5s,
 * 10s, 30s]; signed out, it stops and is rebuilt when a session starts. Components subscribe via the
 * `on(event, handler)` hook.
 *
 * Transport is auto-selected by SignalR (WebSockets, then SSE, then long-polling) — we
 * don't pin one because dashboards behind corporate proxies often need the fallbacks.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  const connectionRef = useRef<HubConnection | null>(null);
  const listenersRef = useRef<Map<string, Set<Listener>>>(new Map());
  const stoppedRef = useRef(false);
  // Bumped by every change of the session (sign-in, sign-out, a tenant switch, an impersonation), which re-runs the
  // connect effect below: the hub's connection belongs to one session, and a new one gets its own.
  const [tokenEpoch, setTokenEpoch] = useState(0);
  useEffect(() => sessionStore.subscribe(() => setTokenEpoch((n) => n + 1)), []);

  useEffect(() => {
    stoppedRef.current = false;
    const backoffs = [0, 2_000, 5_000, 10_000, 30_000];
    // Recursive-retry state (outside SignalR's own auto-reconnect window).
    // Grows on consecutive failures with jitter; caps at 60s so a long
    // outage doesn't park the dashboard in "error" forever yet doesn't
    // hammer the API either. Resets to 0 after a successful connect.
    let consecutiveFailures = 0;
    const nextRetryDelay = () => {
      const base = Math.min(60_000, 2_000 * 2 ** consecutiveFailures);
      const jitter = Math.random() * 0.3 * base; // ±15% randomization
      return base + jitter - 0.15 * base;
    };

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
      // Single dispatch entry per event name — multiple subscribers route through
      // the Set we maintain ourselves. SignalR's `.on()` doesn't dedupe by name so
      // we keep a single sink and fan out client-side. This also lets new
      // components subscribe after the connection is up without re-binding the
      // hub method.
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
      // Pre-register every known server event so subscribers added before any
      // payload arrives don't miss the first message.
      for (const event of [
        "ChatMessageCreated",
        "ChatMessageEdited",
        "ChatMessageDeleted",
        "ChatMessagePinned",
        "ChatMessageUnpinned",
        "ChatChannelMemberAdded",
        "ChatChannelMemberRemoved",
        "ChatChannelMemberRead",
        "ChatChannelAdded",
        "ChatChannelRemoved",
        "ChatChannelRead",
        "ChatReactionChanged",
        "ChatTypingStarted",
        "PresenceChanged",
        "NotificationCreated",
        "UserInfoChanged",
      ]) {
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
      // Torn down while SignalR's chunk / the connection was still building —
      // abort before any start() so we never open a socket we have to stop.
      if (stoppedRef.current) return;
      connectionRef.current = conn;
      wireListeners(conn);

      conn.onreconnecting(() => setStatus("reconnecting"));
      conn.onreconnected(() => {
        consecutiveFailures = 0;
        setStatus("connected");
      });
      conn.onclose(async () => {
        if (stoppedRef.current) return;
        setStatus("error");
        // SignalR's automatic-reconnect gives up after the backoff array runs out.
        // Wait with exponential backoff and rebuild; the BFF adds the session's current token to the new connection.
        consecutiveFailures += 1;
        await new Promise((r) => setTimeout(r, nextRetryDelay()));
        if (!stoppedRef.current) void connect();
      });

      try {
        await conn.start();
        // Cleanup ran while start() was negotiating: it deliberately left this
        // still-"Connecting" socket alone (calling stop() mid-start makes SignalR
        // reject with "Failed to start the HttpConnection before stop() was
        // called", logged at Error level). Now that start() has resolved, stop
        // it cleanly — no race, no error log.
        if (stoppedRef.current) {
          void conn.stop();
          return;
        }
        consecutiveFailures = 0;
        setStatus("connected");
      } catch {
        setStatus("error");
        consecutiveFailures += 1;
        await new Promise((r) => setTimeout(r, nextRetryDelay()));
        if (!stoppedRef.current) void connect();
      }
    };

    void connect();

    return () => {
      stoppedRef.current = true;
      const conn = connectionRef.current;
      connectionRef.current = null;
      // Tear down without re-importing SignalR. HubConnectionState is a
      // string enum ("Disconnected"|"Connecting"|"Connected"|"Disconnecting"|
      // "Reconnecting") in SignalR 10 — comparing against the literal
      // avoids referencing the lazy-loaded module here.
      //
      // Only stop a settled connection. A still-"Connecting" socket is mid
      // initial start(): stopping it here makes SignalR reject start() with
      // "Failed to start the HttpConnection before stop() was called" (Error
      // level). We've set stoppedRef, so connect()'s post-start guard stops it
      // cleanly once start() resolves — start() holds its own `conn` reference.
      if (conn) {
        const state = conn.state as string;
        if (state === "Connected" || state === "Reconnecting") {
          void conn.stop();
        }
      }
      setStatus("idle");
    };
    // tokenEpoch is the only intentional re-run trigger — see the subscribe
    // effect above. Re-running on epoch change tears down the old connection
    // and rebuilds with whatever the factory now returns from storage.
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

  const invoke = useCallback(async (method: string, ...args: unknown[]) => {
    const conn = connectionRef.current;
    // String-literal comparison avoids touching the lazy-imported
    // SignalR module (HubConnectionState is a string enum in v10).
    if (!conn || (conn.state as string) !== "Connected") return;
    try {
      await conn.invoke(method, ...args);
    } catch {
      // Fire-and-forget — typing indicators and the like shouldn't disrupt UI on failure.
    }
  }, []);

  const value = useMemo<RealtimeContextValue>(
    () => ({ status, on, invoke }),
    [status, on, invoke],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
