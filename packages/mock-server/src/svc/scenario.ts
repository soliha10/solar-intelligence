// 2-minute demo scenario (Демо-режим): SCADA anomaly -> automatic mission -> defect -> work order ->
// report (formerly app/demo/scenario.py, 60 s). Each step is held long enough for a viewer to read it:
// the flight takes about half a minute on screen and the drone hovers over a defective panel while the
// finding is shown. It runs inside the backend worker and uses the same services, so
// the dashboard reacts exactly as in operation. As before, two differences are labelled in the UI:
// - the mission is flown by the backend along its real waypoints (the drone simulator only watches);
// - the defect comes from the panel's SIMULATED ground truth (detection_source=DEMO, no confidence).
import type { Ctx } from "../context";
import { catalog, crew, intraday, plantEntryByName, type IntradayRow } from "../fixtures";
import { offsetToLatLon } from "../geometry";
import { CATALOG, HISTORY_RECOMMENDATION } from "../catalog";
import { panelRead } from "../serialize";
import type { DefectRow, MissionRow, UserRow, WaypointRow } from "../types";
import { byId, conflict, nextId, notFound, nowIso, round } from "../util";
import { reportAnomaly } from "./analytics";
import { autoTasks, emitDefectCreated, emitTaskCreated } from "./captures";
import { applyAction, recordTelemetry, statusEvent } from "./missions";
import { generateReport } from "./records";
import { activeMission, recomputeCondition } from "./twin";

export const DURATION_S = 120;
export const STEPS: [number, string, string][] = [
  [0, "scada", "SCADA: мониторинг генерации"],
  [12, "anomaly", "Падение мощности инвертора"],
  [22, "mission", "Автоматическая миссия"],
  [32, "flight", "Облёт ряда дроном"],
  [67, "landed", "Посадка в DJI Dock 3"],
  [78, "task", "Заявка передана бригаде"],
  [91, "report", "Отчёт сформирован"],
  [102, "done", "Итог"],
];
// The summary stays on screen until DURATION_S (the dashboard keeps its clock running).
/** Flight: start and the planned end without hovers; take-off and landing get fixed slots. */
const FLIGHT: [number, number] = [32, 59];
const TAKEOFF_S = 3;
const LANDING_S = 3;
/** Hover over a panel with a finding, so the result can be read before the drone flies on. */
const HOVER_S = 7;
const GT_TYPE: Record<string, DefectRow["defect_type"]> = {
  SOILING: "SOILING",
  HOTSPOT: "HOTSPOT",
  PARTIAL_SHADING: "PARTIAL_SHADING",
  SURFACE_DAMAGE: "VISIBLE_MECHANICAL_DAMAGE",
};
const TITLE_RU: Record<string, string> = { SOILING: "Загрязнение", PARTIAL_SHADING: "Частичное затенение", VISIBLE_MECHANICAL_DAMAGE: "Механическое повреждение" };

interface ScenarioState {
  running: boolean;
  plant_id?: number;
  speed?: number;
  step?: string | null;
  started_at?: string;
  started_ms?: number;
  duration_s?: number;
  result?: Record<string, unknown> | null;
  error?: string | null;
}

export interface ScenarioHost {
  /** A fresh unit of work acting as `user`; events go out on commit(). */
  ctx(user: UserRow): Ctx;
  /** Persist the state after a scenario step. */
  changed(): void;
}

export class DemoScenario {
  private state: ScenarioState = { running: false };

  constructor(
    private readonly host: ScenarioHost,
    private readonly speed = 1,
  ) {}

  status(): Record<string, unknown> {
    const out: Record<string, unknown> = { ...this.state };
    if (this.state.running && this.state.started_ms !== undefined) out.elapsed_s = round(((Date.now() - this.state.started_ms) / 1000) * (this.state.speed ?? 1), 1);
    delete out.started_ms;
    return out;
  }

  start(ctx: Ctx, speed = this.speed): Record<string, unknown> {
    const fault = catalog.demo_fault;
    const entry = catalog.plants.find((p) => p.key === fault.plant)!;
    const plant = ctx.db.plants.find((p) => p.name === entry.name);
    if (!plant) throw notFound("Демо-СЭС (сбросьте демо-данные)");
    const active = activeMission(ctx, plant.id);
    if (active) throw conflict(`Миссия ${active.code} уже выполняется на этой СЭС`);
    if (this.state.running) throw conflict("Демо-сценарий уже запущен");
    this.state = { running: true, plant_id: plant.id, speed, step: null, started_at: nowIso(), started_ms: Date.now(), duration_s: DURATION_S, result: null, error: null };
    const run = new ScenarioRun(this.host, ctx.requireUser(), plant.id, speed, (step) => (this.state.step = step));
    void run.run().then(
      () => {
        this.state = { ...this.state, running: false, step: "done", result: run.result };
      },
      (e: unknown) => {
        const error = e instanceof Error ? e.message : String(e);
        this.state = { ...this.state, running: false, error };
        const c = this.host.ctx(ctx.requireUser());
        c.emit("demo.failed", { error }, { plant_id: plant.id });
        c.commit();
        const mid = run.result.mission_id as number | undefined;
        const m = byId(c.db.missions, mid);
        if (m) m.flown_by_server = false;
        this.host.changed();
      },
    );
    return { ...this.status(), steps: STEPS.map(([t, id, title]) => ({ t, id, title })) };
  }
}

class ScenarioRun {
  readonly result: Record<string, unknown> = {};
  private readonly t0 = Date.now();

  constructor(
    private readonly host: ScenarioHost,
    private readonly user: UserRow,
    private readonly plantId: number,
    private readonly speed: number,
    private readonly onStep: (step: string) => void,
  ) {}

  private now() {
    return ((Date.now() - this.t0) / 1000) * this.speed;
  }

  private async waitUntil(t: number) {
    const delay = ((t - this.now()) / this.speed) * 1000;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }

  /** Run `fn` as one unit of work: publish its events and persist. */
  private work<T>(fn: (ctx: Ctx) => T | Promise<T>): Promise<T> {
    const ctx = this.host.ctx(this.user);
    return Promise.resolve(fn(ctx)).then(
      (v) => {
        ctx.commit();
        this.host.changed();
        return v;
      },
      (e) => {
        ctx.rollback();
        throw e;
      },
    );
  }

  private async step(id: string, detail: Record<string, unknown> = {}) {
    const index = STEPS.findIndex((s) => s[1] === id);
    const [t, , title] = STEPS[index];
    await this.waitUntil(t);
    this.onStep(id);
    await this.work((ctx) => ctx.emit("demo.step", { step: id, index, t, title, duration_s: DURATION_S, detail: structuredClone(detail) }, { plant_id: this.plantId }));
  }

  async run() {
    const fault = catalog.demo_fault;
    const day = catalog.period.demo_day;
    let missionId = 0;
    let entryKey = "";
    let rows: IntradayRow[] = [];
    let inverters: string[] = [];
    let crewCode = "";
    await this.work((ctx) => {
      const plant = byId(ctx.db.plants, this.plantId)!;
      const entry = plantEntryByName(plant.name)!;
      entryKey = entry.key;
      inverters = entry.inverters;
      crewCode = entry.crew;
      rows = intraday[entryKey][day];
    });
    await this.step("scada", { day, inverter: fault.inverter, fault_from: fault.from });
    const hit = rows.find((r) => r.time >= fault.from)!;
    const ref = inverters.find((i) => i !== fault.inverter)!;
    const expected = Number(hit[ref]); // same-size neighbouring inverter = expected output for this irradiance
    const actual = Number(hit[fault.inverter]);
    await this.step("anomaly", { inverter: fault.inverter, time: hit.time, expected_kw: expected, actual_kw: actual });
    await this.work((ctx) => {
      const plant = byId(ctx.db.plants, this.plantId)!;
      const [drop, mission] = reportAnomaly(ctx, plant, { inverter: fault.inverter, expected_kw: expected, actual_kw: actual, observed_at: `${day}T${hit.time}:00+05:00` }, false);
      missionId = mission.id;
      Object.assign(this.result, { drop_pct: drop, mission_code: mission.code, mission_id: mission.id });
    });
    await this.step("mission", { mission_id: missionId, mission_code: this.result.mission_code, rows: [fault.inverter.slice(-1)] });

    await this.waitUntil(STEPS[3][0]);
    await this.work((ctx) => applyAction(ctx, missionId, "start"));
    await this.step("flight", { mission_id: missionId });
    await this.fly(missionId);

    await this.work((ctx) => applyAction(ctx, missionId, "complete"));
    await this.step("landed", { mission_id: missionId, defects: ((this.result.defects as unknown[]) ?? []).length });

    await this.waitUntil(STEPS[5][0]);
    const taskIds = (this.result.task_ids as number[]) ?? [];
    await this.work((ctx) => {
      for (const id of taskIds) {
        const task = byId(ctx.db.tasks, id);
        if (!task) continue;
        task.status = "ASSIGNED";
        task.crew = crewCode;
        task.updated_at = nowIso();
        ctx.emit("task.updated", { id: task.id, status: task.status, crew: crewCode, priority: task.priority, title: task.title }, { plant_id: this.plantId });
      }
    });
    await this.step("task", { task_ids: taskIds, crew: crew(crewCode) });

    await this.waitUntil(STEPS[6][0]);
    await this.work(async (ctx) => {
      const inspection = ctx.db.inspections.find((i) => i.mission_id === missionId)!;
      const report = await generateReport(ctx, inspection.id);
      ctx.emit(
        "report.created",
        { id: report.id, report_number: report.report_number, inspection_id: inspection.id, defect_count: report.defect_count },
        { plant_id: this.plantId },
      );
      Object.assign(this.result, { report_id: report.id, report_number: report.report_number, inspection_id: inspection.id });
    });
    await this.step("report", { report_id: this.result.report_id, report_number: this.result.report_number });

    this.result.estimate = lossEstimate(rows, inverters, catalog.tariff_sum_per_kwh);
    await this.step("done", this.result);
  }

  /**
   * Flight along the real waypoints, telemetry every 0.5 scenario seconds. Take-off and landing get
   * fixed slots, the rest of the route is timed by distance, and the drone hovers HOVER_S over a panel
   * where a defect was found (the flight then ends that much later).
   */
  private async fly(missionId: number) {
    const wps = await this.work((ctx) => ctx.db.waypoints.filter((w) => w.mission_id === missionId).sort((a, b) => a.seq - b.seq));
    const pts = wps.map((w) => w.position);
    const seg = pts.slice(0, -1).map((p, i) => Math.hypot(pts[i + 1][0] - p[0], pts[i + 1][1] - p[1], pts[i + 1][2] - p[2]));
    const [tStart, tEnd] = FLIGHT;
    const last = seg.length - 1;
    const cruise = seg.reduce((a, b, i) => (i === 0 || i === last ? a : a + b), 0) || 1;
    const cruiseS = Math.max(1, tEnd - tStart - TAKEOFF_S - LANDING_S);
    const segS = seg.map((len, i) => (i === 0 ? TAKEOFF_S : i === last ? LANDING_S : (len / cruise) * cruiseS));
    const cum = [0];
    for (const s of segS) cum.push(cum[cum.length - 1] + s);
    const total = cum[cum.length - 1];
    const done = new Set<number>();
    let inspected = 0;
    let flown = 0; // route seconds flown (the clock stops while hovering)
    let hoverUntil = -1;
    let hoverPos: [number, number, number] | null = null;
    for (let t = tStart; ; t += 0.5) {
      await this.waitUntil(t);
      if (t >= hoverUntil) hoverPos = null;
      if (!hoverPos && t > tStart) flown = Math.min(total, flown + 0.5);
      const frac = flown / total;
      let i = segS.findIndex((_, k) => cum[k + 1] >= flown);
      if (i < 0) i = seg.length - 1;
      const local = segS[i] ? (flown - cum[i]) / segS[i] : 1;
      let pos = [0, 1, 2].map((a) => pts[i][a] + (pts[i + 1][a] - pts[i][a]) * local) as [number, number, number];
      const next = pts[i + 1];
      const heading = seg[i] ? (Math.atan2(next[0] - pts[i][0], next[2] - pts[i][2]) * 180) / Math.PI : 0;
      for (const w of hoverPos ? [] : wps.slice(0, local < 1 ? i + 1 : i + 2)) {
        if (hoverPos) break; // the next panels wait until the hover is over
        if (w.kind === "INSPECT" && !done.has(w.id)) {
          done.add(w.id);
          inspected += 1;
          const n = inspected;
          const found = await this.work((ctx) => this.inspect(ctx, missionId, w, n));
          if (found && !hoverPos) {
            hoverUntil = t + HOVER_S;
            hoverPos = [...w.position] as [number, number, number];
          }
        }
      }
      if (hoverPos) pos = hoverPos;
      const still = hoverPos !== null || frac >= 1;
      await this.work((ctx) =>
        recordTelemetry(ctx, missionId, {
          waypoint_seq: wps[Math.min(i + 1, wps.length - 1)].seq,
          position: pos,
          heading_deg: round((((heading % 360) + 360) % 360) - 180, 1),
          altitude: round(pos[1], 1),
          speed: still ? 0 : 6,
          battery_pct: round(96 - 14 * frac, 1),
          scanned_panels: inspected,
        }),
      );
      if (frac >= 1) break;
    }
  }

  /** Inspect one panel; returns the number of defects found on it. */
  private inspect(ctx: Ctx, missionId: number, wpRef: WaypointRow, inspected: number): number {
    const mission = byId(ctx.db.missions, missionId) as MissionRow;
    const plant = byId(ctx.db.plants, mission.plant_id)!;
    const wp = byId(ctx.db.waypoints, wpRef.id)!;
    const panel = byId(ctx.db.panels, wp.panel_id)!;
    wp.status = "CAPTURED";
    panel.inspection_status = "INSPECTED";
    panel.last_inspected_at = nowIso();
    mission.scanned_panels = inspected;
    const inspection = ctx.db.inspections.find((i) => i.mission_id === mission.id)!;
    const gt = panel.sim_original.defects;
    const created: DefectRow[] = [];
    if (gt.length) {
      const d = gt[0];
      const kind = GT_TYPE[d.type] ?? "VISUAL_ANOMALY";
      let severity: DefectRow["severity"] = "MEDIUM";
      let title = TITLE_RU[kind] ?? CATALOG[kind].label;
      let desc = "";
      if (kind === "HOTSPOT") {
        const dt = d.intensity ?? 25;
        severity = dt < 10 ? "LOW" : dt < 20 ? "MEDIUM" : dt < 40 ? "HIGH" : "CRITICAL";
        title = "Перегрев (горячая точка)";
        desc = `ΔT +${Math.round(dt)} °C`;
      }
      const [lat, lon] = offsetToLatLon(plant.latitude, plant.longitude, panel.position[0], panel.position[2]);
      if (!ctx.db.defects.some((x) => x.inspection_id === inspection.id && x.panel_id === panel.id)) {
        const now = nowIso();
        const defect: DefectRow = {
          id: nextId(ctx.db, "defects"),
          inspection_id: inspection.id,
          plant_id: plant.id,
          image_id: null,
          defect_type: kind,
          title: `${title} · ${panel.code}`,
          description: `Демо-сценарий: дефект из симулированной разметки цифрового двойника (не модель ИИ). ${desc}`.trim(),
          severity,
          confidence_score: null,
          latitude: Math.round(lat * 1e7) / 1e7,
          longitude: Math.round(lon * 1e7) / 1e7,
          panel_identifier: panel.code,
          bounding_box: null,
          recommendation: HISTORY_RECOMMENDATION[kind] ?? null,
          detection_source: "DEMO",
          status: "OPEN",
          diagnostic_run_id: null,
          panel_id: panel.id,
          captured_image_id: null,
          model_name: null,
          image_type: kind === "HOTSPOT" ? "THERMAL" : "RGB",
          panel_u: d.u ?? 0.5,
          panel_v: d.v ?? 0.5,
          verification_mission_id: null,
          verification_capture_id: null,
          verification_result: null,
          verified_at: null,
          created_at: now,
          updated_at: now,
        };
        ctx.db.defects.push(defect);
        created.push(defect);
      }
    }
    recomputeCondition(ctx, panel);
    mission.defects_found = ctx.db.defects.filter((x) => x.inspection_id === inspection.id).length;
    for (const d of created) {
      emitDefectCreated(ctx, d, panel, mission);
      const list = (this.result.defects as unknown[]) ?? [];
      list.push({ id: d.id, panel_code: panel.code, title: d.title, severity: d.severity });
      this.result.defects = list;
    }
    for (const task of autoTasks(ctx, mission, panel, created)) {
      emitTaskCreated(ctx, task, panel, mission);
      this.result.task_ids = [...((this.result.task_ids as number[]) ?? []), task.id];
    }
    ctx.emit("panel.updated", panelRead(ctx, panel), { plant_id: plant.id });
    statusEvent(ctx, mission); // progress and defect count for the dashboard mission panel
    return created.length;
  }
}

/** kWh lost on the demo day by the faulty inverter vs its neighbours, and the cost of 30 days unrepaired. */
function lossEstimate(rows: IntradayRow[], inverters: string[], tariff: number) {
  const fault = catalog.demo_fault;
  const others = inverters.filter((i) => i !== fault.inverter);
  const avg = (r: IntradayRow) => others.reduce((s, i) => s + Number(r[i]), 0) / others.length;
  const after = rows.filter((r) => r.time >= fault.from);
  const lost = after.reduce((s, r) => s + Math.max(0, avg(r) - Number(r[fault.inverter])) * 0.25, 0);
  const afterTotal = after.reduce((s, r) => s + avg(r) * 0.25, 0);
  const dayTotal = rows.reduce((s, r) => s + avg(r) * 0.25, 0);
  const fullDay = (lost / Math.max(1e-6, afterTotal)) * dayTotal;
  return {
    lost_today_kwh: round(lost),
    lost_per_day_kwh: round(fullDay),
    unrepaired_30d_kwh: round(fullDay * 30),
    unrepaired_30d_sum: round(fullDay * 30 * tariff),
    tariff_sum_per_kwh: tariff,
    note: "Оценка по демо-модели SCADA, условный тариф",
  };
}
