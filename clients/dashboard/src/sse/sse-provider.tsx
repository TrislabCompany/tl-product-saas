import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { env } from "@/env";
import { sessionStore } from "@/auth/session-store";
import { issueSseToken } from "@/sse/sse-api";
import { SseEventsContext, SseStatusContext, type SseEvent, type SseEventsValue, type SseStatus, type SseStatusValue } from "@/sse/sse-context";

const MAX_EVENTS = 200;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;

function randomId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function* parseSseStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<{ type: string; data: string; id?: string }> {
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });

    // SSE events are delimited by a blank line (\n\n).
    let delimiter: number;
    while ((delimiter = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, delimiter);
      buffer = buffer.slice(delimiter + 2);

      // Skip comments (lines starting with ':') and empty blocks
      const lines = rawEvent.split("\n").filter((l) => l && !l.startsWith(":"));
      if (lines.length === 0) continue;

      let eventType = "message";
      let eventId: string | undefined;
      const dataLines: string[] = [];

      for (const line of lines) {
        const colonIdx = line.indexOf(":");
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        const value = colonIdx === -1 ? "" : line.slice(colonIdx + 1).replace(/^ /, "");
        if (field === "event") eventType = value;
        else if (field === "id") eventId = value;
        else if (field === "data") dataLines.push(value);
      }

      yield { type: eventType, data: dataLines.join("\n"), id: eventId };
    }
  }
}

export function SseProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SseStatus>("idle");
  const [events, setEvents] = useState<SseEvent[]>([]);
  const [eventCount, setEventCount] = useState(0);

  // The stream follows the session: it opens once the auth provider has filled the store (in an effect React runs
  // after this one) and opens again for a new user or tenant.
  const session = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);


  const appendEvent = useCallback((ev: { type: string; data: string; id?: string }) => {
    const entry: SseEvent = {
      id: ev.id ?? randomId(),
      type: ev.type,
      data: tryParseJson(ev.data),
      rawData: ev.data,
      receivedAt: Date.now(),
    };
    setEvents((prev) => {
      const next = [entry, ...prev];
      return next.length > MAX_EVENTS ? next.slice(0, MAX_EVENTS) : next;
    });
    setEventCount((c) => c + 1);
  }, []);

  useEffect(() => {
    // Signed out: nothing to open. The status is already idle (the initial state, or the previous run's cleanup).
    if (!session) return;
    // Each run owns its flag and its connection, so a previous run's loop that wakes up later (after a token
    // request or a backoff) stops instead of opening a second stream.
    let stopped = false;
    let controller: AbortController | null = null;
    let backoff = INITIAL_BACKOFF_MS;

    const connect = async () => {
      // The stream's token is short-lived and single-use: the server checks it only when the stream opens, and the
      // BFF adds the session to the request that asks for it (issueSseToken) as to every /api call. When the server or
      // the network closes the stream, the loop asks for a fresh one.
      while (!stopped) {
        if (!sessionStore.isSignedIn()) {
          setStatus("idle");
          return;
        }

        setStatus((s) => (s === "idle" ? "connecting" : "reconnecting"));

        try {
          const { token } = await issueSseToken();
          if (stopped) return;
          controller = new AbortController();

          const url = `${env.apiBase}/api/v1/sse/stream?token=${encodeURIComponent(token)}`;

          const response = await fetch(url, {
            method: "GET",
            headers: { Accept: "text/event-stream" },
            credentials: "same-origin",
            signal: controller.signal,
          });

          if (!response.ok || !response.body) {
            throw new Error(`SSE stream refused: ${response.status}`);
          }

          setStatus("connected");
          backoff = INITIAL_BACKOFF_MS;

          const reader = response.body.getReader();
          for await (const ev of parseSseStream(reader)) {
            appendEvent(ev);
          }

          // Stream ended cleanly — loop will retry unless stopped.
        } catch (err) {
          if (stopped) return;
          if (err instanceof DOMException && err.name === "AbortError") return;
          setStatus("error");
        }

        if (stopped) return;
        setStatus("reconnecting");
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      }
    };

    void connect();

    return () => {
      stopped = true;
      controller?.abort();
      setStatus("idle");
    };
  }, [appendEvent, session]);

  const statusValue = useMemo<SseStatusValue>(
    () => ({ status, eventCount }),
    [status, eventCount],
  );
  const eventsValue = useMemo<SseEventsValue>(() => ({ events }), [events]);

  return (
    <SseStatusContext.Provider value={statusValue}>
      <SseEventsContext.Provider value={eventsValue}>{children}</SseEventsContext.Provider>
    </SseStatusContext.Provider>
  );
}
