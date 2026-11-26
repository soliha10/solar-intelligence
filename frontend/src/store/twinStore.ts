import { create } from "zustand";
import type { DefectType, ImageType, Severity } from "@/types/api";
import type {
  CaptureDetection,
  CaptureResult,
  Mission,
  MissionDetail,
  Panel,
  PanelCondition,
  Telemetry,
  TwinData,
  TwinEvent,
  Waypoint,
  WaypointStatus,
} from "@/types/twin";

export type ViewMode = "normal" | "inspection" | "thermal";
export type ConnectionState = "idle" | "connecting" | "open" | "closed";

/** A defect record from the backend that has a position on a panel (drives 3D markers). */
export interface TwinDefect {
  id: number;
  panel_id: number;
  defect_type: DefectType;
  severity: Severity;
  confidence_score: number | null;
  image_type: ImageType | null;
  panel_u: number | null;
  panel_v: number | null;
}

export interface CaptureFeedItem {
  waypointId: number;
  panelId: number | null;
  panelCode: string;
  status: "uploading" | "processed" | "failed";
  rgbUrl: string | null;
  thermalUrl: string | null;
  panelBbox: [number, number, number, number] | null;
  detections: CaptureDetection[];
  error: string | null;
  attempts: number;
  ts: string;
}

/** Live values from the local flight controller (not persisted). */
export interface LocalFlightState {
  phase: string;
  progress: number;
  etaSeconds: number;
}

const FEED_LIMIT = 60;

interface TwinState {
  plantId: number | null;
  twin: TwinData | null;
  panels: Record<number, Panel>;
  panelOrder: number[];
  defects: Record<number, TwinDefect>;
  selectedPanelId: number | null;
  hoveredPanelId: number | null;
  viewMode: ViewMode;
  /** Conditions shown; panels/markers with other conditions are dimmed/hidden. */
  visibleConditions: PanelCondition[];
  followDrone: boolean;
  mission: MissionDetail | null;
  telemetry: Telemetry | null;
  local: LocalFlightState | null;
  captures: CaptureFeedItem[];
  connection: ConnectionState;

  loadTwin: (data: TwinData) => void;
  setMission: (mission: MissionDetail | Mission | null) => void;
  applyEvent: (event: TwinEvent) => void;
  applyCaptureResult: (result: CaptureResult) => void;
  upsertCapture: (item: Partial<CaptureFeedItem> & { waypointId: number }) => void;
  setWaypointStatus: (waypointId: number, status: WaypointStatus) => void;
  setLocal: (local: LocalFlightState | null) => void;
  setTelemetry: (t: Telemetry) => void;
  select: (panelId: number | null) => void;
  hover: (panelId: number | null) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleCondition: (c: PanelCondition) => void;
  setFollowDrone: (v: boolean) => void;
  setConnection: (c: ConnectionState) => void;
  reset: () => void;
}

export const ALL_CONDITIONS: PanelCondition[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NORMAL", "NOT_INSPECTED"];

const initial = {
  plantId: null,
  twin: null,
  panels: {},
  panelOrder: [],
  defects: {},
  selectedPanelId: null,
  hoveredPanelId: null,
  viewMode: "normal" as ViewMode,
  visibleConditions: ALL_CONDITIONS,
  followDrone: false,
  mission: null,
  telemetry: null,
  local: null,
  captures: [],
  connection: "idle" as ConnectionState,
};

function isDetail(m: Mission | MissionDetail): m is MissionDetail {
  return Array.isArray((m as MissionDetail).waypoints);
}

function mergeMission(current: MissionDetail | null, next: Mission | MissionDetail): MissionDetail {
  if (isDetail(next)) return next;
  const waypoints: Waypoint[] = current && current.id === next.id ? current.waypoints : [];
  return { ...next, waypoints };
}

function detectionsToDefects(result: CaptureResult): Record<number, TwinDefect> {
  const out: Record<number, TwinDefect> = {};
  for (const d of result.detections) {
    out[d.defect_id] = {
      id: d.defect_id,
      panel_id: result.panel_id,
      defect_type: d.defect_type,
      severity: d.severity,
      confidence_score: d.confidence,
      image_type: d.image_type,
      panel_u: d.panel_u,
      panel_v: d.panel_v,
    };
  }
  return out;
}

export const useTwinStore = create<TwinState>()((set, get) => ({
  ...initial,

  loadTwin: (data) => {
    const panels: Record<number, Panel> = {};
    for (const p of data.panels) panels[p.id] = p;
    const defects: Record<number, TwinDefect> = {};
    for (const d of data.defects ?? []) {
      defects[d.id] = {
        id: d.id,
        panel_id: d.panel_id,
        defect_type: d.defect_type,
        severity: d.severity,
        confidence_score: d.confidence_score,
        image_type: d.image_type,
        panel_u: d.panel_u,
        panel_v: d.panel_v,
      };
    }
    const keepFeed = get().plantId === data.plant.id;
    set({
      plantId: data.plant.id,
      twin: data,
      panels,
      panelOrder: data.panels.map((p) => p.id),
      defects,
      // Keep a mission selected in this view (e.g. ?mission=) when the twin is reloaded without an active one.
      mission: data.active_mission ?? (keepFeed ? get().mission : null),
      telemetry: data.active_mission?.telemetry ?? (keepFeed ? get().telemetry : null),
      captures: keepFeed ? get().captures : [],
      selectedPanelId: keepFeed ? get().selectedPanelId : null,
    });
  },

  setMission: (mission) =>
    set((s) => ({
      mission: mission ? mergeMission(s.mission, mission) : null,
      telemetry: mission?.telemetry ?? (mission && s.mission?.id === mission.id ? s.telemetry : null),
    })),

  applyEvent: (event) => {
    const s = get();
    switch (event.type) {
      case "mission.status": {
        if (event.data.plant_id !== s.plantId) return;
        // Adopt the newest mission of this plant (also covers a restart creating a new mission).
        set({ mission: mergeMission(s.mission, event.data) });
        return;
      }
      case "mission.telemetry": {
        // This tab's own controller is the fresher source while it is flying; ignore the echo.
        const localFlying = s.local !== null && !["IDLE", "COMPLETED", "ABORTED"].includes(s.local.phase);
        if (s.mission?.id === event.data.mission_id && !localFlying) set({ telemetry: event.data });
        return;
      }
      case "capture.processed":
        get().applyCaptureResult(event.data);
        return;
      case "capture.failed":
        get().upsertCapture({ waypointId: event.data.waypoint_id, panelCode: event.data.panel_code, status: "failed", error: event.data.error });
        get().setWaypointStatus(event.data.waypoint_id, "FAILED");
        return;
      case "defect.created": {
        const d = event.data;
        set({
          defects: {
            ...s.defects,
            [d.id]: {
              id: d.id,
              panel_id: d.panel_id,
              defect_type: d.defect_type,
              severity: d.severity,
              confidence_score: d.confidence_score,
              image_type: d.image_type,
              panel_u: d.panel_u,
              panel_v: d.panel_v,
            },
          },
        });
        return;
      }
      case "panel.updated":
        if (s.panels[event.data.id]) set({ panels: { ...s.panels, [event.data.id]: event.data } });
        return;
    }
  },

  applyCaptureResult: (result) => {
    const s = get();
    set({
      panels: s.panels[result.panel.id] ? { ...s.panels, [result.panel.id]: result.panel } : s.panels,
      defects: { ...s.defects, ...detectionsToDefects(result) },
    });
    get().upsertCapture({
      waypointId: result.waypoint_id,
      panelId: result.panel_id,
      panelCode: result.panel_code,
      status: result.status === "PROCESSED" ? "processed" : "failed",
      detections: result.detections,
      error: result.error ?? null,
    });
    get().setWaypointStatus(result.waypoint_id, result.status === "PROCESSED" ? "CAPTURED" : "FAILED");
  },

  upsertCapture: (item) =>
    set((s) => {
      const idx = s.captures.findIndex((c) => c.waypointId === item.waypointId);
      if (idx >= 0) {
        const merged = { ...s.captures[idx], ...item };
        // Keep the locally rendered thumbnails when the server event arrives without them.
        merged.rgbUrl = item.rgbUrl ?? s.captures[idx].rgbUrl;
        merged.thermalUrl = item.thermalUrl ?? s.captures[idx].thermalUrl;
        const captures = [...s.captures];
        captures[idx] = merged;
        return { captures };
      }
      const fresh: CaptureFeedItem = {
        panelId: null,
        panelCode: "",
        status: "uploading",
        rgbUrl: null,
        thermalUrl: null,
        panelBbox: null,
        detections: [],
        error: null,
        attempts: 0,
        ts: new Date().toISOString(),
        ...item,
      };
      return { captures: [fresh, ...s.captures].slice(0, FEED_LIMIT) };
    }),

  setWaypointStatus: (waypointId, status) =>
    set((s) =>
      s.mission
        ? { mission: { ...s.mission, waypoints: s.mission.waypoints.map((w) => (w.id === waypointId ? { ...w, status } : w)) } }
        : {},
    ),

  setLocal: (local) => set({ local }),
  setTelemetry: (telemetry) => set({ telemetry }),
  select: (selectedPanelId) => set({ selectedPanelId }),
  hover: (hoveredPanelId) => set({ hoveredPanelId }),
  setViewMode: (viewMode) => set({ viewMode }),
  toggleCondition: (c) =>
    set((s) => ({
      visibleConditions: s.visibleConditions.includes(c) ? s.visibleConditions.filter((x) => x !== c) : [...s.visibleConditions, c],
    })),
  setFollowDrone: (followDrone) => set({ followDrone }),
  setConnection: (connection) => set({ connection }),
  reset: () => set({ ...initial }),
}));
