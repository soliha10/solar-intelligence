import { http } from "@si/twin-core/services/http";
import type { DemoStep } from "@si/contracts/twin";

// DEMO DATA served from data/mock (services/mock); every payload carries is_demo: true.

export interface Losses {
  kwh: { soiling: number; defects: number; downtime: number };
  total_kwh: number;
  total_sum: number;
}

export interface EnergyKpis {
  energy_kwh: number;
  expected_kwh: number;
  pr: number | null;
  availability: number | null;
  losses: Losses;
}

export interface PlantEnergy {
  plant_id: number;
  key: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  capacity_mw: number;
  status: string;
  blocks: string[];
  inverters: string[];
  crew: string;
  today: EnergyKpis & { date: string };
  last_30d: EnergyKpis;
  year: EnergyKpis;
  soiling_pct: number;
  meteo: { t_min: number; t_max: number; wind_ms: number; cloud: number; rain_mm: number; dust_index: number; dust_storm: boolean };
  last_cleaning: { date: string; reason: "SCHEDULED" | "SMART_CLEANING"; soiling_before_pct: number } | null;
}

export interface MonthEnergy {
  month: string;
  days: number;
  energy_kwh: number;
  expected_kwh: number;
  loss_soiling: number;
  loss_defects: number;
  loss_downtime: number;
  loss_sum: number;
}

export interface Crew {
  code: string;
  name: string;
  base: string;
  members: number;
  plants: string[];
  vehicle: string;
}

export interface Portfolio {
  is_demo: true;
  period: { start: string; end: string; demo_day: string };
  tariff_sum_per_kwh: number;
  tariff_note: string;
  totals: {
    plants: number;
    capacity_mw: number;
    energy_today_kwh: number;
    energy_30d_kwh: number;
    energy_year_kwh: number;
    pr_30d: number | null;
    availability_30d: number | null;
    losses_30d: Losses;
    losses_year: Losses;
  };
  plants: PlantEnergy[];
  monthly: MonthEnergy[];
  crews: Crew[];
}

export interface PlantAnalytics {
  is_demo: true;
  summary: PlantEnergy;
  monthly: MonthEnergy[];
  daily: Record<string, number | boolean | string>[];
  cleanings: { date: string; reason: string; soiling_before_pct: number; crew: string }[];
  outages: { date: string; inverter: string; from: string; to: string }[];
}

export type ScadaRow = { time: string; ghi: number; t_amb: number; expected_kw: number; actual_kw: number } & Record<string, number | string>;

export interface ScadaSeries {
  is_demo: true;
  plant_id: number;
  day: string;
  days: string[];
  step_minutes: number;
  inverters: string[];
  block_kw: number;
  demo_fault: { plant: string; inverter: string; from: string; factor: number; panel: string } | null;
  rows: ScadaRow[];
}

export interface ScenarioStatus {
  running: boolean;
  plant_id?: number;
  step?: DemoStep["step"] | null;
  elapsed_s?: number;
  duration_s?: number;
  error?: string | null;
  result?: ScenarioResult | null;
  steps?: { t: number; id: DemoStep["step"]; title: string }[];
}

export interface ScenarioResult {
  drop_pct?: number;
  mission_code?: string;
  mission_id?: number;
  defects?: { id: number; panel_code: string; title: string; severity: string }[];
  task_ids?: number[];
  report_id?: number;
  report_number?: string;
  inspection_id?: number;
  estimate?: { lost_today_kwh: number; lost_per_day_kwh: number; unrepaired_30d_kwh: number; unrepaired_30d_sum: number; tariff_sum_per_kwh: number; note: string };
}

export const analyticsApi = {
  portfolio: () => http.get<Portfolio>("/analytics/portfolio").then((r) => r.data),
  plant: (id: number) => http.get<PlantAnalytics>(`/analytics/plants/${id}`).then((r) => r.data),
  scada: (plantId: number, day?: string) =>
    http.get<ScadaSeries>("/scada/series", { params: { plant_id: plantId, ...(day ? { day } : {}) } }).then((r) => r.data),
  crews: () => http.get<Crew[]>("/crews").then((r) => r.data),
};

export const scenarioApi = {
  start: () => http.post<ScenarioStatus>("/demo/scenario").then((r) => r.data),
  status: () => http.get<ScenarioStatus>("/demo/scenario").then((r) => r.data),
};
