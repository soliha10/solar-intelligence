// DEMO fixtures generated offline by services/mock (seed 42) and the record of the trained YOLO26
// models (services/ai/models, see docs/AI_MODEL.md). Bundled read-only into the worker.
import catalogJson from "../../../data/mock/catalog.json";
import dailyJson from "../../../data/mock/daily.json";
import historyJson from "../../../data/mock/history.json";
import intradayJson from "../../../data/mock/intraday.json";
import twinJson from "../../../data/mock/twin.json";
import metricsRgb from "./fixtures/ai-metrics-rgb.json";
import metricsThermal from "./fixtures/ai-metrics-thermal.json";
import modelRgb from "./fixtures/ai-model-rgb.json";
import modelThermal from "./fixtures/ai-model-thermal.json";
import type { SimCondition } from "./types";

export interface CatalogPlant {
  key: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  capacity_mw: number;
  blocks: number;
  panels_per_row: number;
  sim_seed: number;
  crew: string;
  defect_rate: number;
  commissioned: string;
  blocks_list: string[];
  inverters: string[];
  block_kw: number;
}

export interface Crew {
  code: string;
  name: string;
  base: string;
  members: number;
  plants: string[];
  vehicle: string;
}

export interface Catalog {
  period: { start: string; end: string; demo_day: string };
  tariff_sum_per_kwh: number;
  tariff_note: string;
  demo_fault: { plant: string; inverter: string; from: string; factor: number; panel: string };
  plants: CatalogPlant[];
  crews: Crew[];
}

export type DailyRow = Record<string, number | boolean | string> & {
  date: string;
  energy_kwh: number;
  expected_kwh: number;
  irradiation_kwh_m2: number;
  loss_soiling_kwh: number;
  loss_defects_kwh: number;
  loss_downtime_kwh: number;
  t_max: number;
  dust_storm: boolean;
  soiling_pct: number;
};

export type IntradayRow = Record<string, number | string> & { time: string };

export interface HistoryFinding {
  panel: string;
  type: string;
  title: string;
  severity: string;
  measurements: Record<string, number>;
  onset: string;
  detected: string;
  status: string;
  resolved: string | null;
  task: { priority: string; crew: string; status: string; completed: string | null; due: string };
}

export interface History {
  inspections: { date: string; findings: HistoryFinding[] }[];
  cleanings: { date: string; reason: string; soiling_before_pct: number; crew: string }[];
  outages: { date: string; inverter: string; from: string; to: string }[];
}

export const catalog = catalogJson as unknown as Catalog;
export const daily = dailyJson as unknown as Record<string, DailyRow[]>;
export const intraday = intradayJson as unknown as Record<string, Record<string, IntradayRow[]>>;
export const history = historyJson as unknown as Record<string, History>;
export const twinGroundTruth = twinJson as unknown as Record<string, Record<string, SimCondition>>;

export const plantEntryByName = (name: string) => catalog.plants.find((p) => p.name === name);
export const crew = (code: string | null | undefined) => (code ? catalog.crews.find((c) => c.code === code) ?? null : null);

/** Offline record of the trained models: shown on the AI page, never run in the browser. */
export const trainedModels = { rgb: modelRgb as Record<string, unknown>, thermal: modelThermal as Record<string, unknown> };
export const trainedMetrics = { rgb: metricsRgb as Record<string, unknown>, thermal: metricsThermal as Record<string, unknown> };
