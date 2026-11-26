import { beforeEach, describe, expect, it } from "vitest";
import { makeMission, makePanels } from "@/drone/testFixtures";
import { homePad } from "@/three/geometry";
import type { CaptureResult, TwinData } from "@/types/twin";
import { useTwinStore } from "./twinStore";

function twin(): TwinData {
  return {
    plant: { id: 1, name: "Demo plant", location_name: "x", is_demo: true, sim_seed: 42 },
    layout: {
      rows: 1,
      panels_per_row: 3,
      row_labels: ["A"],
      constants: {
        module_width: 1,
        module_length: 1.7,
        module_thickness: 0.04,
        tilt_deg: 25,
        module_height: 1.2,
        column_pitch: 1.1,
        row_pitch: 4,
        capture_distance: 3,
        capture_fov_deg: 40,
        capture_size_px: 640,
      },
    },
    home: homePad(1, 3),
    panels: makePanels(),
    drone: makeMission().drone,
    active_mission: makeMission({ status: "RUNNING" }),
  };
}

const result = (): CaptureResult => {
  const panel = { ...makePanels()[1], inspection_status: "INSPECTED" as const, condition: "HIGH" as const, open_defects: 1, last_inspected_at: "2026-11-26T10:05:00Z" };
  return {
    capture_id: 11,
    waypoint_id: 104,
    panel_id: panel.id,
    panel_code: panel.code,
    status: "PROCESSED",
    rgb_url: "/x/rgb",
    thermal_url: "/x/th",
    detections: [
      { defect_id: 900, defect_type: "HOTSPOT", severity: "HIGH", confidence: 0.82, image_type: "THERMAL", bbox: [300, 200, 340, 240], panel_u: 0.4, panel_v: 0.3 },
    ],
    panel,
  };
};

describe("twinStore.applyEvent", () => {
  beforeEach(() => {
    useTwinStore.getState().reset();
    useTwinStore.getState().loadTwin(twin());
  });

  it("capture.processed updates the panel condition, markers and the feed", () => {
    useTwinStore.getState().upsertCapture({ waypointId: 104, panelCode: "PANEL-A02", rgbUrl: "blob:rgb", thermalUrl: "blob:th" });
    useTwinStore.getState().applyEvent({ type: "capture.processed", ts: "t", data: result() });
    const s = useTwinStore.getState();
    expect(s.panels[2].condition).toBe("HIGH");
    expect(s.panels[2].inspection_status).toBe("INSPECTED");
    expect(s.defects[900]).toMatchObject({ panel_id: 2, panel_u: 0.4, panel_v: 0.3, severity: "HIGH" });
    expect(s.captures[0]).toMatchObject({ waypointId: 104, status: "processed", rgbUrl: "blob:rgb" });
    expect(s.mission?.waypoints.find((w) => w.id === 104)?.status).toBe("CAPTURED");
  });

  it("panel.updated replaces the panel record", () => {
    const p = { ...makePanels()[0], condition: "CRITICAL" as const };
    useTwinStore.getState().applyEvent({ type: "panel.updated", ts: "t", data: p });
    expect(useTwinStore.getState().panels[1].condition).toBe("CRITICAL");
  });

  it("mission.status keeps waypoints when the event carries none", () => {
    const { waypoints: _w, ...summary } = makeMission({ status: "PAUSED" });
    useTwinStore.getState().applyEvent({ type: "mission.status", ts: "t", data: summary });
    const m = useTwinStore.getState().mission!;
    expect(m.status).toBe("PAUSED");
    expect(m.waypoints.length).toBeGreaterThan(0);
  });

  it("ignores mission events of another plant", () => {
    const { waypoints: _w, ...summary } = makeMission({ status: "ABORTED", plant_id: 99 });
    useTwinStore.getState().applyEvent({ type: "mission.status", ts: "t", data: summary });
    expect(useTwinStore.getState().mission?.status).toBe("RUNNING");
  });

  it("capture.failed marks the feed item and waypoint failed", () => {
    useTwinStore.getState().applyEvent({ type: "capture.failed", ts: "t", data: { mission_id: 7, waypoint_id: 103, panel_code: "PANEL-A01", error: "AI service unavailable" } });
    const s = useTwinStore.getState();
    expect(s.captures[0]).toMatchObject({ status: "failed", error: "AI service unavailable" });
    expect(s.mission?.waypoints.find((w) => w.id === 103)?.status).toBe("FAILED");
  });

  it("defect.created adds a marker; telemetry applies when not flying locally", () => {
    useTwinStore.getState().applyEvent({
      type: "defect.created",
      ts: "t",
      data: {
        id: 5, panel_id: 3, panel_code: "PANEL-A03", defect_type: "SOILING", title: "Soiling", severity: "MEDIUM", status: "OPEN",
        confidence_score: 0.7, detection_source: "AI_MODEL", image_type: "RGB", panel_u: 0.5, panel_v: 0.8, inspection_id: 3, mission_id: 7, created_at: "t",
      },
    });
    expect(useTwinStore.getState().defects[5].panel_id).toBe(3);
    const tel = { mission_id: 7, waypoint_seq: 4, position: [1, 2, 3] as [number, number, number], heading_deg: 90, altitude: 2, speed: 1, battery_pct: 90, scanned_panels: 1 };
    useTwinStore.getState().applyEvent({ type: "mission.telemetry", ts: "t", data: tel });
    expect(useTwinStore.getState().telemetry?.waypoint_seq).toBe(4);
  });
});
