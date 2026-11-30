import { describe, expect, it } from "vitest";
import type { MissionDetail, Telemetry, TwinEvent } from "@si/contracts/twin";
import { demoStore } from "./demoStore";
import { formatEnergy, formatSum } from "./format";
import { liveBus } from "./liveBus";
import { liveLine, routeProgress } from "./liveLine";
import { inverterDrop } from "./ScadaStream";

const step = (s: string, detail: Record<string, unknown> = {}) =>
  ({ type: "demo.step", ts: "", data: { step: s, index: 0, t: 0, title: s, duration_s: 120, detail } }) as TwinEvent;

describe("demo mode", () => {
  it("measures an inverter drop against its neighbours", () => {
    const row = { time: "14:00", ghi: 600, t_amb: 20, expected_kw: 0, actual_kw: 0, "INV-A": 6000, "INV-B": 6000, "INV-C": 5000 };
    expect(inverterDrop(row, "INV-C", ["INV-A", "INV-B", "INV-C"])).toBeCloseTo(16.67, 1);
    expect(inverterDrop({ ...row, "INV-A": 50, "INV-B": 50 }, "INV-C", ["INV-A", "INV-B", "INV-C"])).toBeNull();
  });

  it("follows scenario steps for its own plant only", () => {
    demoStore.begin({ running: true, plant_id: 7, step: "scada", elapsed_s: 0, duration_s: 120 });
    liveBus.publish(step("anomaly", { inverter: "INV-C" }), 8);
    expect(demoStore.get().step).toBe("scada");
    liveBus.publish(step("anomaly", { inverter: "INV-C" }), 7);
    expect(demoStore.get().details.anomaly).toEqual({ inverter: "INV-C" });
    liveBus.publish(step("done", { report_id: 3 }), 7);
    expect(demoStore.get().finished).toBe(true);
    expect(demoStore.get().result).toEqual({ report_id: 3 });
    demoStore.close();
    expect(demoStore.get().active).toBe(false);
  });

  it("narrates the flight live: mission, take-off, progress, finding, work order", () => {
    const wp = (seq: number, kind: string, position: [number, number, number], panel_code: string | null = null) =>
      ({ id: 100 + seq, seq, kind, position, look_at: null, panel_id: panel_code ? seq : null, panel_code, status: "PENDING" }) as MissionDetail["waypoints"][number];
    const mission = {
      id: 5, code: "MSN-0005", plant_id: 7, status: "RUNNING", rows: ["C"], altitude: 12, total_panels: 2, scanned_panels: 0, flown_by_server: true,
      waypoints: [wp(0, "HOME", [0, 0, 0]), wp(1, "TAKEOFF", [0, 12, 0]), wp(2, "INSPECT", [10, 12, 0], "PANEL-C01"), wp(3, "INSPECT", [20, 12, 0], "PANEL-C02"), wp(4, "LAND", [20, 0, 0])],
    } as unknown as MissionDetail;
    demoStore.begin({ running: true, plant_id: 7, step: "mission", elapsed_s: 22, duration_s: 120 });
    liveBus.publish({ type: "mission.assigned", ts: "", data: mission } as TwinEvent, 7);
    expect(liveLine(demoStore.get(), { mission: null, telemetry: null }, 22)).toMatchObject({ key: "demo.live.planned", vars: { code: "MSN-0005", wps: 5 } });

    liveBus.publish(step("flight"), 7);
    const tel = (waypoint_seq: number, position: [number, number, number], scanned_panels = 0) => ({ waypoint_seq, position, heading_deg: 0, altitude: position[1], speed: 6, battery_pct: 90, scanned_panels }) as Telemetry;
    expect(liveLine(demoStore.get(), { mission, telemetry: tel(1, [0, 6, 0]) }, 33)?.key).toBe("demo.live.takeoff");
    const flying = liveLine(demoStore.get(), { mission, telemetry: tel(3, [15, 12, 0], 1) }, 40);
    expect(flying).toMatchObject({ key: "demo.live.flyingPanel", vars: { panel: "PANEL-C02", n: 1, total: 2 } });
    expect(routeProgress(mission, tel(3, [15, 12, 0]))).toBeCloseTo(27 / 44, 2);

    liveBus.publish({ type: "defect.created", ts: "", data: { id: 9, panel_id: 3, panel_code: "PANEL-C02", defect_type: "HOTSPOT", severity: "HIGH", confidence_score: null, detection_source: "DEMO", mission_id: 5 } } as unknown as TwinEvent, 7);
    liveBus.publish({ type: "task.created", ts: "", data: { id: 4, title: "t", priority: "URGENT", status: "OPEN", defect_id: 9, panel_code: "PANEL-C02", mission_id: 5, created_at: "" } } as TwinEvent, 7);
    const finding = liveLine(demoStore.get(), { mission, telemetry: tel(3, [20, 12, 0], 2) }, 45);
    expect(finding?.key).toBe("demo.live.findingDemo"); // DEMO defect: no model confidence is shown
    expect(finding?.vars?.task).toMatch(/^#4 /);
    // After the hover the line goes back to the flight.
    expect(liveLine(demoStore.get(), { mission, telemetry: tel(4, [20, 6, 0], 2) }, 55, Date.now() + 9000)?.key).toBe("demo.live.landing");
    demoStore.close();
  });

  it("formats energy and money in Russian units", () => {
    expect(formatEnergy(2_500)).toMatch(/МВт·ч$/);
    expect(formatEnergy(3_200_000)).toMatch(/ГВт·ч$/);
    expect(formatSum(171_090_845)).toMatch(/млн сум$/);
  });
});
