// Request context of the in-browser backend: state, file storage, current user and the event queue.
import type { State, UserRow } from "./types";

/** Binary storage for captures, uploaded images and PDF reports (IndexedDB in the worker, memory in tests). */
export interface FileStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | undefined>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, Blob>();
  async put(key: string, blob: Blob) {
    this.files.set(key, blob);
  }
  async get(key: string) {
    return this.files.get(key);
  }
  async remove(key: string) {
    this.files.delete(key);
  }
  async clear() {
    this.files.clear();
  }
}

/** URL of a stored file. The page-side client swaps it for an object URL before React sees it. */
export const FILE_PREFIX = "/api/v1/files/";
export const fileUrl = (key: string) => FILE_PREFIX + encodeURIComponent(key);

export interface EmitOptions {
  plant_id?: number | null;
  mission_id?: number | null;
  drone_sim?: boolean;
}

export interface EventMessage {
  type: string;
  ts: string;
  data: unknown;
}

export interface QueuedEvent {
  channels: string[];
  message: EventMessage;
}

/**
 * One unit of work. Events are queued and published only when the work succeeds (the former API
 * broadcast after the transaction committed), so clients never see events of a failed request.
 */
export class Ctx {
  readonly pending: QueuedEvent[] = [];

  constructor(
    readonly db: State,
    readonly files: FileStore,
    public user: UserRow | null,
    readonly publish: (events: QueuedEvent[]) => void,
    readonly fonts: () => Promise<{ regular: ArrayBuffer; bold: ArrayBuffer } | null>,
  ) {}

  emit(type: string, data: unknown, opts: EmitOptions = {}) {
    const channels: string[] = [];
    if (opts.plant_id != null) channels.push(`plants/${opts.plant_id}`);
    if (opts.mission_id != null) channels.push(`missions/${opts.mission_id}`);
    if (opts.drone_sim) channels.push("drone-sim");
    // Deep copy: later mutations of the state must not change an already queued payload.
    this.pending.push({ channels, message: { type, ts: new Date().toISOString(), data: structuredClone(data) } });
  }

  /** Publish queued events (end of a request, or a step of the demo scenario). */
  commit() {
    const events = this.pending.splice(0);
    if (events.length) this.publish(events);
  }

  rollback() {
    this.pending.length = 0;
  }

  get userId(): number | null {
    return this.user?.id ?? null;
  }

  requireUser(): UserRow {
    if (!this.user) throw new Error("No user in context");
    return this.user;
  }
}
