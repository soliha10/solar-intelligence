// Test fixtures mirroring backend waypoint generation (spec §2) for a 1×3 layout.
import { capturePosition, homePad, panelCentre } from "@si/twin-core/three/geometry";
import type { MissionDetail, Panel, Vec3, Waypoint } from "@si/contracts/twin";

export const ROWS = 1;
export const PER_ROW = 3;
export const ALT = 8;

export function makePanels(): Panel[] {
  return Array.from({ length: PER_ROW }, (_, c) => ({
    id: c + 1,
    code: `PANEL-A${String(c + 1).padStart(2, "0")}`,
    row_label: "A",
    row_index: 0,
    col_index: c,
    position: panelCentre(0, c, ROWS, PER_ROW),
    inspection_status: "NOT_INSPECTED" as const,
    condition: "NOT_INSPECTED" as const,
    last_inspected_at: null,
    open_defects: 0,
    sim_condition: { defects: [] },
  }));
}

export function makeWaypoints(): Waypoint[] {
  const home = homePad(ROWS, PER_ROW);
  const panels = makePanels();
  const wps: Omit<Waypoint, "id" | "seq">[] = [
    { kind: "HOME", position: home, look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
    { kind: "TAKEOFF", position: [home[0], ALT, home[2]], look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
    { kind: "TRANSIT", position: [panels[0].position[0], ALT, panels[0].position[2]], look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
    ...panels.map((p) => ({
      kind: "INSPECT" as const,
      position: capturePosition(p.position),
      look_at: p.position,
      panel_id: p.id,
      panel_code: p.code,
      status: "PENDING" as const,
    })),
    { kind: "TRANSIT", position: [panels[2].position[0], ALT, panels[2].position[2]] as Vec3, look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
    { kind: "RETURN", position: [home[0], ALT, home[2]], look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
    { kind: "LAND", position: home, look_at: null, panel_id: null, panel_code: null, status: "PENDING" },
  ];
  return wps.map((w, i) => ({ ...w, id: 100 + i, seq: i }));
}

export function makeMission(overrides: Partial<MissionDetail> = {}): MissionDetail {
  return {
    id: 7,
    code: "MSN-0007",
    plant_id: 1,
    plant_name: "Demo plant",
    drone: { id: 1, name: "SIM-DRONE-01", model: "Simulated quadcopter", serial_number: "SIM-1", is_simulated: true, status: "IDLE" },
    inspection_id: 3,
    status: "PLANNED",
    rows: ["A"],
    altitude: ALT,
    speed: 4,
    total_panels: PER_ROW,
    scanned_panels: 0,
    defects_found: 0,
    current_waypoint_seq: 0,
    telemetry: null,
    is_simulated: true,
    started_at: null,
    completed_at: null,
    created_by: null,
    created_at: "2026-11-26T10:00:00Z",
    waypoints: makeWaypoints(),
    ...overrides,
  };
}
