import { useSyncExternalStore } from "react";
import type { DefectType, Severity, TaskPriority, TaskStatus } from "@si/contracts/api";
import type { DemoStep, Mission, MissionDetail } from "@si/contracts/twin";
import type { ScenarioResult, ScenarioStatus } from "./api";
import { liveBus } from "./liveBus";

export type StepId = DemoStep["step"];

/** What the scenario has done so far, collected from the plant events (feeds the live "Now:" line). */
export interface DemoLive {
  mission: Mission | MissionDetail | null;
  defects: { id: number; panel_code: string; defect_type: DefectType; severity: Severity; confidence: number | null; demo: boolean; at: number }[];
  tasks: { id: number; title: string; priority: TaskPriority; status: TaskStatus; crew: string | null; defect_id: number | null; panel_code: string }[];
  report: { report_number: string; defect_count: number } | null;
}

export interface DemoState {
  active: boolean;
  visible: boolean;
  plantId: number | null;
  startedAt: number; // client ms, aligned to the server's elapsed time
  duration: number;
  steps: { t: number; id: StepId; title: string }[];
  step: StepId | null;
  details: Partial<Record<StepId, Record<string, unknown>>>;
  live: DemoLive;
  result: ScenarioResult | null;
  error: string | null;
  finished: boolean;
}

const emptyLive: DemoLive = { mission: null, defects: [], tasks: [], report: null };
const initial: DemoState = {
  active: false, visible: false, plantId: null, startedAt: 0, duration: 120, steps: [], step: null, details: {}, live: emptyLive, result: null, error: null, finished: false,
};
let state = initial;
const subs = new Set<() => void>();
const set = (patch: Partial<DemoState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};
const setLive = (patch: Partial<DemoLive>) => set({ live: { ...state.live, ...patch } });

liveBus.subscribe((e, plantId) => {
  if (!state.active || plantId !== state.plantId) return;
  const live = state.live;
  switch (e.type) {
    case "demo.step": {
      const d = e.data;
      set({ step: d.step, details: { ...state.details, [d.step]: d.detail }, ...(d.step === "done" ? { finished: true, result: d.detail as ScenarioResult } : {}) });
      return;
    }
    case "demo.failed":
      set({ error: e.data.error, finished: true });
      return;
    case "mission.assigned":
    case "mission.status": {
      // The scenario's mission is the one the backend flies; keep the waypoints of mission.assigned.
      const m = e.data;
      const own = live.mission ? live.mission.id === m.id : !!m.flown_by_server && !state.finished;
      if (own) setLive({ mission: "waypoints" in m ? m : { ...(live.mission ?? {}), ...m } });
      return;
    }
    case "defect.created": {
      const d = e.data;
      if (live.mission && d.mission_id !== live.mission.id) return;
      const item = { id: d.id, panel_code: d.panel_code, defect_type: d.defect_type, severity: d.severity, confidence: d.confidence_score, demo: d.detection_source === "DEMO", at: Date.now() };
      setLive({ defects: [...live.defects.filter((x) => x.id !== d.id), item] });
      return;
    }
    case "task.created": {
      const d = e.data;
      if (live.mission && d.mission_id !== live.mission.id) return;
      const item = { id: d.id, title: d.title, priority: d.priority, status: d.status as TaskStatus, crew: null, defect_id: d.defect_id, panel_code: d.panel_code };
      setLive({ tasks: [...live.tasks.filter((x) => x.id !== d.id), item] });
      return;
    }
    case "task.updated": {
      const d = e.data;
      setLive({ tasks: live.tasks.map((x) => (x.id === d.id ? { ...x, status: d.status as TaskStatus, crew: d.crew } : x)) });
      return;
    }
    case "report.created":
      setLive({ report: { report_number: e.data.report_number, defect_count: e.data.defect_count } });
      return;
  }
});

export const demoStore = {
  get: () => state,
  subscribe(fn: () => void) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  begin(s: ScenarioStatus) {
    set({
      ...initial,
      active: true,
      visible: true,
      plantId: s.plant_id ?? null,
      startedAt: Date.now() - (s.elapsed_s ?? 0) * 1000,
      duration: s.duration_s ?? 120,
      steps: s.steps ?? state.steps,
      step: s.step ?? null,
    });
  },
  hide: () => set({ visible: false }),
  show: () => set({ visible: true }),
  close: () => set(initial),
};

export const useDemo = () => useSyncExternalStore(demoStore.subscribe, demoStore.get);
