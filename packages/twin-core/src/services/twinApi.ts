import type { Page } from "@si/contracts/api";
import type {
  AIModelInfo,
  CaptureResult,
  CapturedImage,
  Mission,
  MissionDetail,
  ModalityMetrics,
  Panel,
  PanelDetail,
  Telemetry,
  TwinData,
} from "@si/contracts/twin";
import type { Query } from "@si/contracts/api";
import { http, tokenStore } from "./http";

const get = <T>(url: string, params?: Query) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T>(url: string, body?: unknown) => http.post<T>(url, body).then((r) => r.data);

export type MissionAction = "start" | "pause" | "resume" | "stop" | "return-home" | "complete" | "restart";

export const twinApi = {
  twin: (plantId: number) => get<TwinData>(`/plants/${plantId}/twin`),
  panels: (plantId: number) => get<Panel[]>(`/plants/${plantId}/panels`),
  panel: (panelId: number) => get<PanelDetail>(`/panels/${panelId}`),
};

export const missionsApi = {
  list: (q?: Query) => get<Page<Mission>>("/missions", q),
  get: (id: number) => get<MissionDetail>(`/missions/${id}`),
  create: (body: { plant_id: number; rows?: string[]; altitude?: number; speed?: number }) =>
    post<MissionDetail>("/missions", body),
  action: (id: number, action: MissionAction) => post<MissionDetail>(`/missions/${id}/${action}`),
  telemetry: (id: number, body: Telemetry) => post<void>(`/missions/${id}/telemetry`, body),
  /** Upload the RGB + thermal capture of one INSPECT waypoint. Idempotent per waypoint. */
  capture: (
    id: number,
    payload: { waypointId: number; rgb: Blob; thermal: Blob; panelBbox: [number, number, number, number]; meta?: object },
  ) => {
    const form = new FormData();
    form.append("waypoint_id", String(payload.waypointId));
    form.append("rgb", payload.rgb, `wp${payload.waypointId}_rgb.jpg`);
    form.append("thermal", payload.thermal, `wp${payload.waypointId}_thermal.jpg`);
    form.append("panel_bbox", payload.panelBbox.map((n) => Math.round(n)).join(","));
    if (payload.meta) form.append("meta", JSON.stringify(payload.meta));
    return http.post<CaptureResult>(`/missions/${id}/captures`, form).then((r) => r.data);
  },
  captures: (q: Query) => get<Page<CapturedImage>>("/captures", q),
};

export const aiApi = {
  models: () => get<AIModelInfo[]>("/ai/models"),
  metrics: () => get<{ rgb: ModalityMetrics | null; thermal: ModalityMetrics | null }>("/ai/metrics"),
  status: () => get<{ reachable: boolean; detail: string | null; simulated?: boolean }>("/ai/status"),
};

export const demoApi = {
  reset: () => post<{ plant_id: number }>("/demo/reset"),
};

/**
 * Address of an event channel, in the shape of the former WebSocket URL. The in-browser backend
 * serves the channel over the worker port (see hooks/useTwinSocket.ts `connect`).
 */
export function wsUrl(channel: `plants/${number}` | `missions/${number}` | "drone-sim"): string {
  const token = encodeURIComponent(tokenStore.get() ?? "");
  return `/api/v1/ws/${channel}?token=${token}`;
}
