import { useEffect, useRef } from "react";
import { subscribe } from "@si/mock-server/client";
import { tokenStore } from "@si/twin-core/services/http";
import { wsUrl } from "@si/twin-core/services/twinApi";
import { useTwinStore, type ConnectionState } from "@si/twin-core/store/twinStore";
import type { TwinEvent } from "@si/contracts/twin";

const MAX_BACKOFF_MS = 15_000;

/** Parse a channel message into a TwinEvent (ignores anything malformed). */
export function parseTwinEvent(raw: unknown): TwinEvent | null {
  if (typeof raw !== "string") return null;
  try {
    const msg = JSON.parse(raw) as { type?: unknown; data?: unknown };
    return typeof msg.type === "string" && msg.data && typeof msg.data === "object" ? (msg as TwinEvent) : null;
  } catch {
    return null;
  }
}

/**
 * Subscribe to an event channel of the in-browser backend (the former WebSocket `url`, e.g.
 * "/api/v1/ws/plants/1?token=..."). Same contract as before: `onState` follows the connection,
 * a refused subscription (no or expired token) is retried with exponential backoff, and
 * `onReconnect` runs after a successful retry so the caller can refetch missed state.
 */
export function connect(
  url: string,
  onEvent: (e: TwinEvent) => void,
  onState: (s: ConnectionState) => void,
  onReconnect: () => void,
): () => void {
  const parsed = new URL(url, "http://local");
  const channel = parsed.pathname.replace(/^.*\/ws\//, "");
  const token = parsed.searchParams.get("token") || null;
  let closed = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | null = null;

  const open = () => {
    onState("connecting");
    stop = subscribe(
      channel,
      tokenStore.get() ?? token,
      (message) => {
        const m = message as { type?: unknown; data?: unknown } | null;
        if (!closed && m && typeof m.type === "string" && m.data && typeof m.data === "object") onEvent(m as TwinEvent);
      },
      (status) => {
        if (closed) return;
        if (status === 200) {
          if (attempt > 0) onReconnect();
          attempt = 0;
          onState("open");
          return;
        }
        stop?.();
        onState("closed");
        const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt++);
        timer = setTimeout(open, delay);
      },
    );
  };
  open();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    stop?.();
  };
}

/**
 * Subscribes to the plant channel (and the active mission channel) and feeds events into the
 * twin store. Reconnects with exponential backoff; `onResync` is called after a reconnect so the
 * caller can refetch state that may have been missed.
 */
export function useTwinSocket(plantId: number | null, missionId: number | null, onResync?: () => void) {
  const applyEvent = useTwinStore((s) => s.applyEvent);
  const setConnection = useTwinStore((s) => s.setConnection);
  const resync = useRef(onResync);
  resync.current = onResync;

  useEffect(() => {
    if (!plantId) return;
    const stop = connect(wsUrl(`plants/${plantId}`), applyEvent, setConnection, () => resync.current?.());
    return () => {
      stop();
      setConnection("idle");
    };
  }, [plantId, applyEvent, setConnection]);

  useEffect(() => {
    if (!missionId) return;
    // Mission channel carries telemetry/capture events; its state is not shown separately.
    return connect(wsUrl(`missions/${missionId}`), applyEvent, () => undefined, () => resync.current?.());
  }, [missionId, applyEvent]);
}

/**
 * Drone simulator channel: mission assignments and status changes for every plant.
 * Requires an account allowed to fly missions (drone operator service account).
 */
export function useDroneSimSocket(onEvent: (e: TwinEvent) => void, onState: (s: ConnectionState) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const stateHandler = useRef(onState);
  stateHandler.current = onState;
  useEffect(() => connect(wsUrl("drone-sim"), (e) => handler.current(e), (s) => stateHandler.current(s), () => undefined), []);
}
