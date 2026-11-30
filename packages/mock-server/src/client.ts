// Page side of the in-browser backend: an axios adapter that sends /api/v1/* requests to the shared
// backend worker, channel subscriptions that replace the WebSockets, and resolution of stored-file
// URLs into object URLs so <img> tags can show captures and uploads.
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { FILE_PREFIX } from "./context";
import type { ClientMessage, HostMessage } from "./host";
import type { MockRequest } from "./server";

/** Served at the origin root by the dashboard, so the dashboard and /sim/ share one worker. */
export const WORKER_URL = "/si-mock-worker.js";

interface Port {
  postMessage(message: ClientMessage): void;
}

let port: Port | null = null;
let seq = 0;
const pending = new Map<number, (m: Extract<HostMessage, { t: "res" }>) => void>();
const subs = new Map<number, { onEvent: (m: unknown) => void; onStatus: (status: number) => void; chain: Promise<void> }>();

function dispatch(e: MessageEvent<HostMessage>) {
  const msg = e.data;
  if (msg.t === "res") {
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  } else if (msg.t === "sub-state") {
    subs.get(msg.id)?.onStatus(msg.status);
  } else if (msg.t === "evt") {
    const sub = subs.get(msg.id);
    // Resolve file URLs first, keep the event order per subscription.
    if (sub) sub.chain = sub.chain.then(() => resolveFiles(msg.message)).then((m) => subs.get(msg.id)?.onEvent(m), () => undefined);
  }
}

function getPort(): Port {
  if (port) return port;
  if (typeof SharedWorker !== "undefined") {
    const worker = new SharedWorker(WORKER_URL, { name: "si-mock-backend" });
    worker.port.onmessage = dispatch;
    worker.port.start();
    port = worker.port as unknown as Port;
  } else {
    // No SharedWorker (some mobile browsers, tests): run the backend in this page.
    const channel = new MessageChannel();
    channel.port1.onmessage = dispatch;
    channel.port1.start();
    void import("./host").then((h) => h.createHost()).then((host) => host.connect(channel.port2 as never));
    port = channel.port1 as unknown as Port;
  }
  if (typeof addEventListener === "function") addEventListener("pagehide", () => port?.postMessage({ t: "bye" }));
  return port;
}

/** One request to the backend. */
export function request(req: MockRequest): Promise<Extract<HostMessage, { t: "res" }>> {
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    getPort().postMessage({ t: "req", id, req });
  });
}

// --- Stored files -> object URLs ----------------------------------------------------------------------

const objectUrls = new Map<string, Promise<string>>();

function objectUrl(fileUrl: string): Promise<string> {
  let url = objectUrls.get(fileUrl);
  if (!url) {
    url = request({ method: "GET", path: fileUrl.slice("/api/v1".length) }).then((res) =>
      res.status === 200 && res.data instanceof Blob ? URL.createObjectURL(res.data) : fileUrl,
    );
    objectUrls.set(fileUrl, url);
  }
  return url;
}

/** Replace every "/api/v1/files/..." string in a payload with an object URL of the stored Blob. */
export async function resolveFiles<T>(value: T): Promise<T> {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (v.startsWith(FILE_PREFIX)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object" && !(v instanceof Blob)) Object.values(v).forEach(walk);
  };
  walk(value);
  if (!found.size || typeof URL.createObjectURL !== "function") return value;
  const map = new Map(await Promise.all([...found].map(async (u) => [u, await objectUrl(u)] as const)));
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === "object" && !(v instanceof Blob)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return swap(value) as T;
}

// --- axios adapter -----------------------------------------------------------------------------------------

function toBody(data: unknown): unknown {
  if (typeof FormData !== "undefined" && data instanceof FormData) {
    const entries: [string, string | Blob, string | undefined][] = [];
    data.forEach((v, k) => entries.push([k, v, typeof v === "string" ? undefined : (v as File).name]));
    return { __form: true, entries };
  }
  if (typeof data === "string" && data) {
    try {
      return JSON.parse(data);
    } catch {
      return data;
    }
  }
  return data ?? undefined;
}

/** axios adapter: same request/response contract as the former HTTP API, served by the worker. */
export async function mockAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const base = typeof location !== "undefined" ? location.origin : "http://localhost";
  const target = new URL(`${(config.baseURL ?? "").replace(/\/$/, "")}/${(config.url ?? "").replace(/^\//, "")}`, base);
  for (const [k, v] of Object.entries((config.params ?? {}) as Record<string, unknown>))
    if (v !== undefined && v !== null) target.searchParams.set(k, String(v));
  const auth = AxiosHeaders.from(config.headers).get("Authorization");
  const token = typeof auth === "string" && auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const body = toBody(config.data);
  const res = await request({
    method: (config.method ?? "get").toUpperCase(),
    path: target.pathname.replace(/^\/api\/v1/, ""),
    query: Object.fromEntries(target.searchParams),
    body,
    token,
  });
  if (config.onUploadProgress && body && typeof body === "object" && "__form" in body) {
    const total = (body as unknown as { entries: [string, string | Blob][] }).entries.reduce((s, [, v]) => s + (v instanceof Blob ? v.size : v.length), 0);
    config.onUploadProgress({ loaded: total, total, progress: 1, bytes: total, lengthComputable: true } as never);
  }
  const data = res.data instanceof Blob ? res.data : await resolveFiles(res.data);
  const response: AxiosResponse = {
    data,
    status: res.status,
    statusText: String(res.status),
    headers: new AxiosHeaders(res.headers ?? { "content-type": "application/json" }),
    config,
    request: null,
  };
  const ok = config.validateStatus ? config.validateStatus(res.status) : res.status >= 200 && res.status < 300;
  if (!ok)
    throw new AxiosError(
      `Request failed with status code ${res.status}`,
      res.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      response,
    );
  return response;
}

// --- Channels (replacement for the WebSockets) --------------------------------------------------------------

/**
 * Subscribe to an event channel ("plants/1", "missions/7", "drone-sim"). `onStatus` gets 200 when
 * the subscription is accepted, 401/403 when the token is missing or not allowed.
 */
export function subscribe(channel: string, token: string | null, onEvent: (message: unknown) => void, onStatus: (status: number) => void): () => void {
  const id = ++seq;
  subs.set(id, { onEvent, onStatus, chain: Promise.resolve() });
  getPort().postMessage({ t: "sub", id, channel, token });
  return () => {
    subs.delete(id);
    port?.postMessage({ t: "unsub", id });
  };
}
