// Hosts one MockServer for many pages: request/response and channel subscriptions over MessagePorts,
// state and files persisted to IndexedDB. Used by the SharedWorker (worker.ts) and, when a browser
// has no SharedWorker, inside the page itself (then each tab has its own backend).
import { MemoryFileStore, type FileStore, type QueuedEvent } from "./context";
import { MockServer, type MockRequest } from "./server";
import type { State } from "./types";

export type ClientMessage =
  | { t: "req"; id: number; req: MockRequest }
  | { t: "sub"; id: number; channel: string; token: string | null }
  | { t: "unsub"; id: number }
  | { t: "bye" };

export type HostMessage =
  | { t: "res"; id: number; status: number; data: unknown; headers?: Record<string, string> }
  | { t: "sub-state"; id: number; status: number }
  | { t: "evt"; id: number; message: QueuedEvent["message"] };

export interface PortLike {
  postMessage(message: HostMessage): void;
  onmessage: ((e: MessageEvent<ClientMessage>) => void) | null;
  start?: () => void;
}

const DB_NAME = "si-mock-backend";
const STATE_KEY = "main";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("state");
      req.result.createObjectStore("files");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null); // private mode etc.: run in memory
  });
}

function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

class IdbFileStore implements FileStore {
  constructor(private readonly db: IDBDatabase) {}
  async put(key: string, blob: Blob) {
    await tx(this.db, "files", "readwrite", (s) => s.put(blob, key));
  }
  async get(key: string) {
    return (await tx<Blob | undefined>(this.db, "files", "readonly", (s) => s.get(key))) ?? undefined;
  }
  async remove(key: string) {
    await tx(this.db, "files", "readwrite", (s) => s.delete(key));
  }
  async clear() {
    await tx(this.db, "files", "readwrite", (s) => s.clear());
  }
}

let fontCache: Promise<{ regular: ArrayBuffer; bold: ArrayBuffer } | null> | null = null;

/** DejaVu Sans for the PDF report (Cyrillic), served by the dashboard from /fonts. */
function loadFonts() {
  fontCache ??= Promise.all(["/fonts/DejaVuSans.ttf", "/fonts/DejaVuSans-Bold.ttf"].map((u) => fetch(u).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(u))))))
    .then(([regular, bold]) => ({ regular, bold }))
    .catch(() => {
      fontCache = null;
      return null;
    });
  return fontCache;
}

export async function createHost() {
  const idb = await openDb();
  const saved = idb ? await tx<State | undefined>(idb, "state", "readonly", (s) => s.get(STATE_KEY)).catch(() => undefined) : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    if (!idb) return;
    clearTimeout(timer);
    timer = setTimeout(() => void tx(idb, "state", "readwrite", (s) => s.put(server.db, STATE_KEY)).catch((e) => console.warn("[mock-server] save failed", e)), 300);
  };
  const server = new MockServer({ state: saved ?? null, files: idb ? new IdbFileStore(idb) : new MemoryFileStore(), fonts: loadFonts, onChange: save });
  if (!saved) save();

  const ports = new Map<PortLike, Map<number, string>>();
  server.onEvents((events) => {
    for (const [port, subs] of ports)
      for (const { channels, message } of events)
        for (const [id, channel] of subs) if (channels.includes(channel)) port.postMessage({ t: "evt", id, message });
  });

  return {
    server,
    connect(port: PortLike) {
      const subs = new Map<number, string>();
      ports.set(port, subs);
      port.onmessage = (e) => {
        const msg = e.data;
        if (msg.t === "req") {
          void server.handle(msg.req).then((res) => port.postMessage({ t: "res", id: msg.id, ...res }));
        } else if (msg.t === "sub") {
          const status = server.authorizeChannel(msg.channel, msg.token);
          if (status === 200) subs.set(msg.id, msg.channel);
          port.postMessage({ t: "sub-state", id: msg.id, status });
        } else if (msg.t === "unsub") {
          subs.delete(msg.id);
        } else if (msg.t === "bye") {
          ports.delete(port);
        }
      };
      port.start?.();
    },
  };
}
