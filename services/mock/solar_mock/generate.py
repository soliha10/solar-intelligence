"""Deterministic demo dataset for the platform (seed 42, no network, stdlib only).

    python3 -m solar_mock --out ../../data/mock        # run from services/mock
    python3 -m solar_mock --check                      # verify committed fixtures are up to date

Writes JSON fixtures that the API serves read-only (DEMO DATA everywhere):
  catalog.json   plants, blocks/inverters, O&M crews, tariff, period, demo fault
  daily.json     per plant per day: energy, weather-adjusted expected energy, losses by cause
                 (soiling, defects, downtime) in kWh, meteo (t, wind, clouds, rain, dust)
  intraday.json  15-minute SCADA for the last 7 days: GHI, ambient t, expected and actual kW per inverter
  history.json   12 months of inspections with findings, O&M work orders, cleanings, inverter outages
  twin.json      simulated ground truth of every digital-twin panel (drives the 3D scene and the
                 browser's simulated detector)
"""

import argparse
import json
import random
import sys
from dataclasses import asdict
from datetime import date, timedelta
from pathlib import Path

from . import physics
from .catalog import (
    CREWS,
    DEMO_DAY,
    DEMO_FAULT,
    INTRADAY_DAYS,
    PERIOD_END,
    PERIOD_START,
    PLANTS,
    SEED,
    TARIFF_SUM_PER_KWH,
    TZ_OFFSET_H,
    Plant,
)
from .history import generate_history
from .simulation import simulated_condition

VERSION = "1.0"
DEFAULT_OUT = Path(__file__).resolve().parents[3] / "data" / "mock"
SMART_CLEANING_THRESHOLD = 0.05  # soiling loss that triggers an unscheduled cleaning (concept: Smart Cleaning)


def _days(start: date, end: date):
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def _open_losses(history: dict, d: date) -> dict[str, float]:
    """Block -> fraction of output lost to open defects on day d."""
    out: dict[str, float] = {}
    for insp in history["inspections"]:
        for f in insp["findings"]:
            onset = date.fromisoformat(f["onset"])
            end = date.fromisoformat(f["resolved"]) if f["resolved"] else PERIOD_END + timedelta(days=1)
            if onset <= d < end:
                out[f["block"]] = out.get(f["block"], 0.0) + f["loss_fraction"]
    return out


def simulate_plant(plant: Plant, rng: random.Random, history: dict):
    daily, intraday = [], {}
    cleanings, outages = [], []
    soiling = 0.01
    last_clean = PERIOD_START - timedelta(days=rng.randint(5, 20))
    anomaly = 0.0
    intraday_from = DEMO_DAY - timedelta(days=INTRADAY_DAYS - 1)
    fh, fm = map(int, DEMO_FAULT["from"].split(":"))

    for d in _days(PERIOD_START, DEMO_DAY):
        w = physics.daily_weather(rng, d, anomaly)
        anomaly = w["anomaly"]
        # --- soiling dynamics: dust accumulates, rain washes, cleanings reset ---------------
        soiling += plant.soiling_rate * (0.5 + w["dust_index"]) + (rng.uniform(0.015, 0.035) if w["dust_storm"] else 0)
        if w["rain_mm"] >= 3:
            soiling *= 0.45
        reason = None
        if (d - last_clean).days >= plant.cleaning_every_days:
            reason = "SCHEDULED"
        elif soiling >= SMART_CLEANING_THRESHOLD:
            reason = "SMART_CLEANING"
        if reason:
            cleanings.append({"date": d.isoformat(), "reason": reason, "soiling_before_pct": round(soiling * 100, 1), "crew": "CLN-1"})
            soiling, last_clean = 0.004, d
        soiling = min(soiling, 0.2)

        # --- inverter outages: rare, a few hours -------------------------------------------
        outage = None
        if rng.random() < 0.006 * plant.blocks:
            block = rng.choice(plant.block_labels)
            start_h = rng.randint(9, 14)
            outage = {"block": block, "from_h": start_h, "to_h": start_h + rng.randint(2, 5)}
            outages.append({"date": d.isoformat(), "inverter": f"INV-{block}", "from": f"{start_h:02d}:00", "to": f"{outage['to_h']:02d}:00"})

        defect_loss = _open_losses(history, d)
        demo_fault = plant.key == DEMO_FAULT["plant"] and d == DEMO_DAY
        keep_intraday = d >= intraday_from
        rows = []
        tot = {"irr": 0.0, "expected": 0.0, "energy": 0.0, "soiling": 0.0, "defects": 0.0, "downtime": 0.0}
        for i in range(96):
            hour = i * 0.25
            cz = physics.cos_zenith(plant.latitude, plant.longitude, d, hour + 0.125, TZ_OFFSET_H)
            jitter = 1 - (rng.uniform(0, 0.25) * w["cloud"]) if w["cloud"] > 0.2 else 1.0
            ghi = physics.ghi_clear(cz) * physics.cloud_attenuation(w["cloud"]) * jitter
            t_amb = physics.t_amb_at(w, hour)
            tot["irr"] += ghi * 0.25 / 1000
            row = {"time": f"{int(hour):02d}:{int(round((hour % 1) * 60)):02d}", "ghi": round(ghi), "t_amb": round(t_amb, 1)}
            expected_total = 0.0
            for b, block in enumerate(plant.block_labels):
                exp_kw = physics.pv_kw(plant.block_kw, ghi, t_amb, plant.inverter_eff[b])
                soil_kw = exp_kw * soiling
                share = min(defect_loss.get(block, 0.0), 0.5)
                if demo_fault and f"INV-{block}" == DEMO_FAULT["inverter"] and (int(hour), round((hour % 1) * 60)) >= (fh, fm):
                    share = 1 - (1 - share) * DEMO_FAULT["factor"]
                def_kw = (exp_kw - soil_kw) * share
                actual = exp_kw - soil_kw - def_kw
                down = outage is not None and outage["block"] == block and outage["from_h"] <= hour < outage["to_h"]
                if down:
                    tot["downtime"] += actual * 0.25
                    actual = 0.0
                elif actual > 0:
                    actual = min(exp_kw, actual * (1 + rng.uniform(-0.006, 0.006)))
                expected_total += exp_kw
                tot["soiling"] += soil_kw * 0.25
                tot["defects"] += def_kw * 0.25
                tot["energy"] += actual * 0.25
                row[f"INV-{block}"] = round(actual, 1)
            tot["expected"] += expected_total * 0.25
            row["expected_kw"] = round(expected_total, 1)
            row["actual_kw"] = round(sum(row[f"INV-{b}"] for b in plant.block_labels), 1)
            if keep_intraday:
                rows.append(row)
        if keep_intraday:
            intraday[d.isoformat()] = rows
        daily.append({
            "date": d.isoformat(),
            "irradiation_kwh_m2": round(tot["irr"], 2),
            "expected_kwh": round(tot["expected"]),
            "energy_kwh": round(tot["energy"]),
            "loss_soiling_kwh": round(tot["soiling"]),
            "loss_defects_kwh": round(tot["defects"]),
            "loss_downtime_kwh": round(tot["downtime"]),
            "soiling_pct": round(soiling * 100, 2),
            "t_min": w["t_min"], "t_max": w["t_max"], "wind_ms": w["wind_ms"], "cloud": w["cloud"],
            "rain_mm": w["rain_mm"], "dust_index": w["dust_index"], "dust_storm": w["dust_storm"],
        })
    return daily, intraday, cleanings, outages


def build() -> dict[str, dict]:
    catalog = {
        "_comment": "ДЕМО-ДАННЫЕ: fictional plants, simulated SCADA/meteo. Generated by services/mock (solar_mock).",
        "generator": {"name": "solar_mock", "version": VERSION, "seed": SEED},
        "period": {"start": PERIOD_START.isoformat(), "end": DEMO_DAY.isoformat(), "demo_day": DEMO_DAY.isoformat()},
        "tariff_sum_per_kwh": TARIFF_SUM_PER_KWH,
        "tariff_note": "Условный тариф для демо-оценки потерь",
        "timezone": f"UTC+{TZ_OFFSET_H}",
        "demo_fault": DEMO_FAULT,
        "plants": [
            {**{k: v for k, v in asdict(p).items() if k not in ("inverter_eff", "commissioned")},
             "commissioned": p.commissioned.isoformat(), "blocks_list": p.block_labels, "inverters": p.inverters,
             "block_kw": round(p.block_kw, 1)}
            for p in PLANTS
        ],
        "crews": CREWS,
    }
    daily, intraday, history = {}, {}, {}
    for p in PLANTS:
        prng = random.Random(f"{SEED}:{p.key}")
        h = generate_history(p, prng, physics.season)
        d, i, cleanings, outages = simulate_plant(p, prng, h)
        h["cleanings"], h["outages"] = cleanings, outages
        daily[p.key], intraday[p.key], history[p.key] = d, i, h
    twin = {p.key: twin_ground_truth(p) for p in PLANTS}
    return {"catalog": catalog, "daily": daily, "intraday": intraday, "history": history, "twin": twin}


def twin_ground_truth(plant: Plant) -> dict[str, dict]:
    """Panel code -> simulated condition, the same values the former API stored in solar_panels.sim_condition."""
    out = {}
    for r, row in enumerate(plant.block_labels):
        for c in range(plant.panels_per_row):
            code = f"PANEL-{row}{c + 1:02d}"
            out[code] = simulated_condition(plant.sim_seed, code, plant.defect_rate)
    return out


def dumps(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--check", action="store_true", help="exit 1 if the fixtures in --out differ from a fresh build")
    args = ap.parse_args(argv)
    data = build()
    if args.check:
        stale = [n for n, obj in data.items() if not (args.out / f"{n}.json").exists() or (args.out / f"{n}.json").read_text(encoding="utf-8") != dumps(obj)]
        if stale:
            print("Out of date:", ", ".join(stale), file=sys.stderr)
            return 1
        print("Fixtures are up to date.")
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    for name, obj in data.items():
        (args.out / f"{name}.json").write_text(dumps(obj), encoding="utf-8")
    sizes = ", ".join(f"{n}.json {(args.out / f'{n}.json').stat().st_size // 1024} KB" for n in data)
    print(f"Wrote {args.out}: {sizes}")
    return 0
