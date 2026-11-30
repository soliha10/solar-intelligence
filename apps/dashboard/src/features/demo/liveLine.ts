import type { MissionDetail, Telemetry, Vec3 } from "@si/contracts/twin";
import type { MessageKey } from "@/i18n";
import type { Vars } from "@si/twin-core/i18n";
import { DEFECT_TYPE_LABEL, PRIORITY_LABEL, SEVERITY_LABEL, TASK_STATUS_LABEL } from "@si/twin-core/utils/labels";
import { formatNumber } from "@/utils/format";
import type { DemoState } from "./demoStore";
import { formatEnergy, formatSum } from "./format";

/** The live "Now:" line of the demo caption: a message key and its parameters. */
export interface LiveLine {
  key: MessageKey;
  vars?: Vars;
}

/** A finding stays in the line this long (the scenario hovers 7 s over the panel). */
export const FINDING_MS = 8000;

// Demo clock for the SCADA chart: 0..12 s plays 06:00..14:00 (15-min index 24..56).
export const scadaIndex = (s: number) => Math.round(24 + Math.min(1, s / 12) * 32);
const clock = (index: number) => `${String(Math.floor(index / 4)).padStart(2, "0")}:${String((index % 4) * 15).padStart(2, "0")}`;

const dist = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Share of the route flown: whole segments before the target waypoint plus the part of the current one. */
export function routeProgress(mission: MissionDetail, tel: Telemetry): number {
  const wps = [...mission.waypoints].sort((a, b) => a.seq - b.seq);
  let total = 0;
  let flown = 0;
  for (let i = 0; i < wps.length - 1; i++) {
    const len = dist(wps[i].position, wps[i + 1].position);
    total += len;
    if (wps[i + 1].seq < tel.waypoint_seq) flown += len;
    else if (wps[i + 1].seq === tel.waypoint_seq) flown += Math.min(len, dist(wps[i].position, tel.position));
  }
  return total ? Math.min(1, flown / total) : 0;
}

/**
 * What is happening right now, from the scenario's step details, the plant events collected by the
 * demo store and (on the twin page) the mission and telemetry of the twin store.
 */
export function liveLine(demo: DemoState, twin: { mission: MissionDetail | null; telemetry: Telemetry | null }, elapsed: number, now = Date.now()): LiveLine | null {
  if (demo.error) return null;
  const { live, details } = demo;
  const m = live.mission;
  const code = m?.code ?? (details.mission?.mission_code as string | undefined) ?? "";
  const total = m?.total_panels ?? 0;
  const anomaly = details.anomaly as { inverter?: string; time?: string; expected_kw?: number; actual_kw?: number } | undefined;
  const drop = anomaly?.expected_kw && anomaly.actual_kw != null ? formatNumber((1 - anomaly.actual_kw / anomaly.expected_kw) * 100, 1) : "";
  const finding = live.defects[live.defects.length - 1];
  switch (demo.step) {
    case null:
    case "scada":
      return { key: "demo.live.scada", vars: { time: clock(scadaIndex(elapsed)) } };
    case "anomaly":
      return { key: "demo.live.anomaly", vars: { inverter: anomaly?.inverter ?? "", time: anomaly?.time ?? "", drop } };
    case "mission":
      return {
        key: "demo.live.planned",
        vars: { code, rows: m?.rows.join(", ") ?? "", n: total, wps: m && "waypoints" in m ? m.waypoints.length : "-", alt: m?.altitude ?? "-" },
      };
    case "flight": {
      if (finding && now - finding.at < FINDING_MS) {
        const task = live.tasks.find((x) => x.defect_id === finding.id);
        const conf = finding.confidence != null ? `${formatNumber(finding.confidence * 100, 0)} %` : null;
        return {
          key: conf ? "demo.live.findingAi" : "demo.live.findingDemo",
          vars: {
            panel: finding.panel_code,
            type: DEFECT_TYPE_LABEL[finding.defect_type] ?? finding.defect_type,
            severity: SEVERITY_LABEL[finding.severity] ?? finding.severity,
            conf: conf ?? "",
            task: task ? `#${task.id} (${PRIORITY_LABEL[task.priority] ?? task.priority})` : "-",
          },
        };
      }
      const mission = twin.mission && m && twin.mission.id === m.id ? twin.mission : null;
      const tel = mission ? twin.telemetry : null;
      const scanned = tel?.scanned_panels ?? m?.scanned_panels ?? 0;
      if (!mission || !tel) return { key: "demo.live.flyingShort", vars: { code, n: scanned, total } };
      const target = mission.waypoints.find((w) => w.seq === tel.waypoint_seq);
      const alt = formatNumber(tel.altitude, 0);
      if (!target || target.kind === "TAKEOFF") return { key: "demo.live.takeoff", vars: { code, alt, target: mission.altitude } };
      if (target.kind === "RETURN") return { key: "demo.live.return", vars: { code, n: scanned, total, battery: Math.round(tel.battery_pct) } };
      if (target.kind === "LAND") return { key: "demo.live.landing", vars: { code, alt } };
      const vars = { code, p: Math.round(routeProgress(mission, tel) * 100), n: scanned, total, alt, battery: Math.round(tel.battery_pct) };
      return target.kind === "INSPECT" && target.panel_code
        ? { key: "demo.live.flyingPanel", vars: { ...vars, panel: target.panel_code } }
        : { key: "demo.live.flying", vars };
    }
    case "landed":
      return { key: "demo.live.landed", vars: { code, n: m?.scanned_panels ?? 0, total, defects: live.defects.length, tasks: live.tasks.length } };
    case "task": {
      const task = live.tasks[0];
      const crew = (details.task as { crew?: { name: string } } | undefined)?.crew?.name ?? task?.crew ?? "";
      return task
        ? { key: "demo.live.task", vars: { id: task.id, panel: task.panel_code, crew, status: TASK_STATUS_LABEL[task.status] ?? task.status } }
        : { key: "demo.live.noTask" };
    }
    case "report": {
      const number = live.report?.report_number ?? (details.report?.report_number as string | undefined) ?? "";
      return { key: "demo.live.report", vars: { number, n: live.report?.defect_count ?? live.defects.length } };
    }
    case "done": {
      const est = demo.result?.estimate;
      return est ? { key: "demo.live.done", vars: { today: formatEnergy(est.lost_today_kwh, 1), sum: formatSum(est.unrepaired_30d_sum) } } : null;
    }
  }
}
