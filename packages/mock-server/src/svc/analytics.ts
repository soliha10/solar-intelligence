// Energy KPIs, SCADA series and the SCADA anomaly trigger, built from the DEMO fixtures
// (app/demo/analytics.py, app/api/v1/scada.py). Every payload carries is_demo: true.
//
// PR = energy / (capacity * irradiation); availability = 1 - downtime losses / expected energy;
// losses are relative to the weather-adjusted expected output; money = kWh * the demo tariff.
import type { Ctx } from "../context";
import { catalog, daily, history, intraday, plantEntryByName, type CatalogPlant, type DailyRow } from "../fixtures";
import { ROW_LABELS } from "../geometry";
import { getPlant } from "../serialize";
import type { MissionRow, PlantRow } from "../types";
import { conflict, HttpError, invalid, notFound, round } from "../util";
import { createMission } from "./missions";
import { activeMission } from "./twin";

const LOSS_KEYS = ["loss_soiling_kwh", "loss_defects_kwh", "loss_downtime_kwh"] as const;
const sum = (rows: DailyRow[], key: string) => rows.reduce((s, r) => s + Number(r[key]), 0);

function losses(rows: DailyRow[], tariff: number) {
  const kwh = { soiling: round(sum(rows, "loss_soiling_kwh")), defects: round(sum(rows, "loss_defects_kwh")), downtime: round(sum(rows, "loss_downtime_kwh")) };
  const total = kwh.soiling + kwh.defects + kwh.downtime;
  return { kwh, total_kwh: total, total_sum: round(total * tariff) };
}

function kpis(entry: CatalogPlant, rows: DailyRow[], tariff: number) {
  const capKw = entry.capacity_mw * 1000;
  const energy = sum(rows, "energy_kwh");
  const expected = sum(rows, "expected_kwh");
  const irr = sum(rows, "irradiation_kwh_m2");
  return {
    energy_kwh: round(energy),
    expected_kwh: round(expected),
    pr: irr ? round(energy / (capKw * irr), 3) : null,
    availability: expected ? round(1 - sum(rows, "loss_downtime_kwh") / expected, 4) : null,
    losses: losses(rows, tariff),
  };
}

function monthly(rows: DailyRow[], tariff: number) {
  const buckets = new Map<string, DailyRow[]>();
  for (const r of rows) buckets.set(r.date.slice(0, 7), [...(buckets.get(r.date.slice(0, 7)) ?? []), r]);
  return [...buckets.entries()].map(([month, items]) => ({
    month,
    days: items.length,
    energy_kwh: round(sum(items, "energy_kwh")),
    expected_kwh: round(sum(items, "expected_kwh")),
    loss_soiling: round(sum(items, "loss_soiling_kwh")),
    loss_defects: round(sum(items, "loss_defects_kwh")),
    loss_downtime: round(sum(items, "loss_downtime_kwh")),
    loss_sum: round(LOSS_KEYS.reduce((s, k) => s + sum(items, k), 0) * tariff),
    t_max_avg: round(sum(items, "t_max") / items.length, 1),
    dust_storms: items.filter((i) => i.dust_storm).length,
  }));
}

function entryOf(plant: PlantRow): CatalogPlant {
  const entry = plantEntryByName(plant.name);
  if (!entry) throw notFound("Демо-данные SCADA для этой СЭС");
  return entry;
}

function plantSummary(plant: PlantRow, entry: CatalogPlant, tariff: number) {
  const rows = daily[entry.key];
  const today = rows[rows.length - 1];
  const hist = history[entry.key];
  return {
    plant_id: plant.id,
    key: entry.key,
    name: plant.name,
    region: entry.region,
    latitude: plant.latitude,
    longitude: plant.longitude,
    capacity_mw: entry.capacity_mw,
    status: plant.status,
    blocks: entry.blocks_list,
    inverters: entry.inverters,
    crew: entry.crew,
    today: { ...kpis(entry, [today], tariff), date: today.date },
    last_30d: kpis(entry, rows.slice(-30), tariff),
    year: kpis(entry, rows, tariff),
    soiling_pct: today.soiling_pct,
    meteo: Object.fromEntries(["t_min", "t_max", "wind_ms", "cloud", "rain_mm", "dust_index", "dust_storm"].map((k) => [k, today[k]])),
    last_cleaning: hist.cleanings.at(-1) ?? null,
  };
}

export function portfolio(ctx: Ctx) {
  const tariff = catalog.tariff_sum_per_kwh;
  const pairs = [...ctx.db.plants]
    .sort((a, b) => a.id - b.id)
    .map((p) => [p, plantEntryByName(p.name)] as const)
    .filter((x): x is readonly [PlantRow, CatalogPlant] => !!x[1]);
  const plants = pairs.map(([p, e]) => plantSummary(p, e, tariff));
  const allRows = pairs.map(([, e]) => daily[e.key]);
  const merged: DailyRow[] = allRows.length
    ? allRows[0].map((_, k) => {
        const day = allRows.map((rows) => rows[k]);
        return {
          date: day[0].date,
          ...Object.fromEntries(["energy_kwh", "expected_kwh", ...LOSS_KEYS].map((key) => [key, day.reduce((s, r) => s + Number(r[key]), 0)])),
          t_max: day.reduce((s, r) => s + r.t_max, 0) / day.length,
          dust_storm: day.some((r) => r.dust_storm),
        } as DailyRow;
      })
    : [];
  const total = (path: "today" | "last_30d" | "year", key: "energy_kwh") => round(plants.reduce((s, p) => s + p[path][key], 0));
  const cap = plants.reduce((s, p) => s + p.capacity_mw, 0);
  return {
    is_demo: true,
    period: catalog.period,
    tariff_sum_per_kwh: tariff,
    tariff_note: catalog.tariff_note,
    totals: {
      plants: plants.length,
      capacity_mw: cap,
      energy_today_kwh: total("today", "energy_kwh"),
      energy_30d_kwh: total("last_30d", "energy_kwh"),
      energy_year_kwh: total("year", "energy_kwh"),
      pr_30d: cap ? round(plants.reduce((s, p) => s + (p.last_30d.pr ?? 0) * p.capacity_mw, 0) / cap, 3) : null,
      availability_30d: cap ? round(plants.reduce((s, p) => s + (p.last_30d.availability ?? 0) * p.capacity_mw, 0) / cap, 4) : null,
      losses_30d: losses(allRows.flatMap((rows) => rows.slice(-30)), tariff),
      losses_year: losses(allRows.flat(), tariff),
    },
    plants,
    monthly: merged.length ? monthly(merged, tariff) : [],
    crews: catalog.crews,
  };
}

export function plantAnalytics(ctx: Ctx, plantId: number) {
  const plant = getPlant(ctx, plantId);
  const entry = entryOf(plant);
  const tariff = catalog.tariff_sum_per_kwh;
  const rows = daily[entry.key];
  const hist = history[entry.key];
  return {
    is_demo: true,
    summary: plantSummary(plant, entry, tariff),
    monthly: monthly(rows, tariff),
    daily: rows.slice(-30),
    cleanings: hist.cleanings,
    outages: hist.outages,
  };
}

export function scadaSeries(ctx: Ctx, plantId: number, day: string | undefined) {
  if (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day))
    throw new HttpError(422, [{ loc: ["query", "day"], msg: "String should match pattern '^\\d{4}-\\d{2}-\\d{2}$'" }]);
  const plant = getPlant(ctx, plantId);
  const entry = entryOf(plant);
  const days = intraday[entry.key];
  const d = day ?? catalog.period.demo_day;
  if (!days[d]) throw notFound(`Ряд SCADA за ${d}`);
  const fault = catalog.demo_fault;
  return {
    is_demo: true,
    plant_id: plant.id,
    day: d,
    days: Object.keys(days).sort(),
    step_minutes: 15,
    inverters: entry.inverters,
    block_kw: entry.block_kw,
    demo_fault: fault.plant === entry.key && d === catalog.period.demo_day ? fault : null,
    rows: days[d],
  };
}

export const MIN_DROP_PCT = 8.0;

/** Validate an inverter drop and plan an inspection of the row that inverter feeds. */
export function reportAnomaly(
  ctx: Ctx,
  plant: PlantRow,
  a: { inverter: string; expected_kw: number; actual_kw: number; observed_at: string },
  notifyDroneSim = true,
): [number, MissionRow] {
  if (!/^INV-[A-Z]$/.test(a.inverter)) throw new HttpError(422, [{ loc: ["body", "inverter"], msg: "String should match pattern '^INV-[A-Z]$'" }]);
  if (!(a.expected_kw > 0) || !(a.actual_kw >= 0)) throw new HttpError(422, [{ loc: ["body", "expected_kw"], msg: "Invalid value" }]);
  const row = a.inverter.slice(-1);
  if (!ROW_LABELS.slice(0, plant.layout_rows).includes(row)) throw invalid(`${a.inverter} не питает ни один ряд этой СЭС`);
  const drop = round((1 - a.actual_kw / a.expected_kw) * 100, 1);
  if (drop < MIN_DROP_PCT) throw invalid(`Падение ${drop}% ниже порога инспекции ${MIN_DROP_PCT}%`);
  const active = activeMission(ctx, plant.id);
  if (active) throw conflict(`Миссия ${active.code} уже выполняется на этой СЭС`);
  ctx.emit("scada.anomaly", { plant_id: plant.id, ...a, drop_pct: drop, rows: [row] }, { plant_id: plant.id });
  const mission = createMission(ctx, { plant_id: plant.id, rows: [row] }, { notifyDroneSim });
  return [drop, mission];
}
