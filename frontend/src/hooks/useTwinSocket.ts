import { useEffect, useRef } from "react";
import { wsUrl } from "@/services/twinApi";
import { useTwinStore, type ConnectionState } from "@/store/twinStore";
import type { TwinEvent } from "@/types/twin";

const MAX_BACKOFF_MS = 15_000;

/** Parse a WebSocket message into a TwinEvent (ignores anything malformed). */
export function parseTwinEvent(raw: unknown): TwinEvent | null {
  if (typeof raw !== "string") return null;
  try {
    const msg = JSON.parse(raw) as { type?: unknown; data?: unknown };
    return typeof msg.type === "string" && msg.data && typeof msg.data === "object" ? (msg as TwinEvent) : null;
  } catch {
    return null;
  }
}

function connect(
  url: string,
  onEvent: (e: TwinEvent) => void,
  onState: (s: ConnectionState) => void,
  onReconnect: () => void,
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    onState("connecting");
    ws = new WebSocket(url);
    ws.onopen = () => {
      if (attempt > 0) onReconnect();
      attempt = 0;
      onState("open");
    };
    ws.onmessage = (m) => {
      const event = parseTwinEvent(m.data);
      if (event) onEvent(event);
    };
    ws.onclose = () => {
      if (closed) return;
      onState("closed");
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt++);
      timer = setTimeout(open, delay);
    };
    ws.onerror = () => ws?.close();
  };
  open();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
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
