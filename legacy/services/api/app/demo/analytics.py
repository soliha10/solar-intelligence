"""Energy KPIs and loss estimates computed from the DEMO fixtures.

- PR (performance ratio) = energy / (capacity * irradiation).
- Availability = 1 - downtime losses / expected energy.
- Losses are relative to the weather-adjusted expected output (what SCADA should have produced in the
  observed sun and temperature), split by cause. Money = kWh * the conditional demo tariff.
"""

from collections import OrderedDict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.demo import fixtures
from app.models import SolarPlant

LOSS_KEYS = ("loss_soiling_kwh", "loss_defects_kwh", "loss_downtime_kwh")


def _sum(rows: list[dict], key: str) -> float:
    return float(sum(r[key] for r in rows))


def _losses(rows: list[dict], tariff: float) -> dict[str, Any]:
    kwh = {k.removeprefix("loss_").removesuffix("_kwh"): round(_sum(rows, k)) for k in LOSS_KEYS}
    total = sum(kwh.values())
    return {"kwh": kwh, "total_kwh": total, "total_sum": round(total * tariff)}


def _kpis(entry: dict, rows: list[dict], tariff: float) -> dict[str, Any]:
    cap_kw = entry["capacity_mw"] * 1000
    energy, expected, irr = _sum(rows, "energy_kwh"), _sum(rows, "expected_kwh"), _sum(rows, "irradiation_kwh_m2")
    return {
        "energy_kwh": round(energy),
        "expected_kwh": round(expected),
        "pr": round(energy / (cap_kw * irr), 3) if irr else None,
        "availability": round(1 - _sum(rows, "loss_downtime_kwh") / expected, 4) if expected else None,
        "losses": _losses(rows, tariff),
    }


def monthly(rows: list[dict], tariff: float) -> list[dict[str, Any]]:
    buckets: OrderedDict[str, list[dict]] = OrderedDict()
    for r in rows:
        buckets.setdefault(r["date"][:7], []).append(r)
    out = []
    for month, items in buckets.items():
        out.append({
            "month": month,
            "days": len(items),
            "energy_kwh": round(_sum(items, "energy_kwh")),
            "expected_kwh": round(_sum(items, "expected_kwh")),
            **{k.removesuffix("_kwh"): round(_sum(items, k)) for k in LOSS_KEYS},
            "loss_sum": round(sum(_sum(items, k) for k in LOSS_KEYS) * tariff),
            "t_max_avg": round(_sum(items, "t_max") / len(items), 1),
            "dust_storms": sum(1 for i in items if i["dust_storm"]),
        })
    return out


def _demo_plants(db: Session) -> list[tuple[SolarPlant, dict]]:
    out = []
    for plant in db.scalars(select(SolarPlant).order_by(SolarPlant.id)):
        entry = fixtures.plant_entry_by_name(plant.name)
        if entry is not None:
            out.append((plant, entry))
    return out


def plant_summary(plant: SolarPlant, entry: dict, tariff: float) -> dict[str, Any]:
    rows = fixtures.daily(entry["key"])
    today = rows[-1]
    hist = fixtures.history(entry["key"])
    return {
        "plant_id": plant.id,
        "key": entry["key"],
        "name": plant.name,
        "region": entry["region"],
        "latitude": plant.latitude,
        "longitude": plant.longitude,
        "capacity_mw": entry["capacity_mw"],
        "status": plant.status,
        "blocks": entry["blocks_list"],
        "inverters": entry["inverters"],
        "crew": entry["crew"],
        "today": {**_kpis(entry, [today], tariff), "date": today["date"]},
        "last_30d": _kpis(entry, rows[-30:], tariff),
        "year": _kpis(entry, rows, tariff),
        "soiling_pct": today["soiling_pct"],
        "meteo": {k: today[k] for k in ("t_min", "t_max", "wind_ms", "cloud", "rain_mm", "dust_index", "dust_storm")},
        "last_cleaning": hist["cleanings"][-1] if hist["cleanings"] else None,
    }


def portfolio(db: Session) -> dict[str, Any]:
    if not fixtures.available():
        raise NotFoundError("Демо-данные (data/mock)")
    cat = fixtures.catalog()
    tariff = cat["tariff_sum_per_kwh"]
    pairs = _demo_plants(db)
    plants = [plant_summary(p, e, tariff) for p, e in pairs]
    all_rows: list[list[dict]] = [fixtures.daily(e["key"]) for _, e in pairs]
    merged: list[dict] = []
    if all_rows:
        for day_rows in zip(*all_rows, strict=True):
            merged.append({
                "date": day_rows[0]["date"],
                **{k: sum(r[k] for r in day_rows) for k in ("energy_kwh", "expected_kwh", *LOSS_KEYS)},
                "t_max": sum(r["t_max"] for r in day_rows) / len(day_rows),
                "dust_storm": any(r["dust_storm"] for r in day_rows),
            })

    def total(path: str, key: str) -> float:
        return round(sum(p[path][key] for p in plants))

    cap = sum(p["capacity_mw"] for p in plants)
    return {
        "is_demo": True,
        "period": cat["period"],
        "tariff_sum_per_kwh": tariff,
        "tariff_note": cat["tariff_note"],
        "totals": {
            "plants": len(plants),
            "capacity_mw": cap,
            "energy_today_kwh": total("today", "energy_kwh"),
            "energy_30d_kwh": total("last_30d", "energy_kwh"),
            "energy_year_kwh": total("year", "energy_kwh"),
            "pr_30d": round(sum(p["last_30d"]["pr"] * p["capacity_mw"] for p in plants) / cap, 3) if cap else None,
            "availability_30d": round(sum(p["last_30d"]["availability"] * p["capacity_mw"] for p in plants) / cap, 4) if cap else None,
            "losses_30d": _losses([r for rows in all_rows for r in rows[-30:]], tariff),
            "losses_year": _losses([r for rows in all_rows for r in rows], tariff),
        },
        "plants": plants,
        "monthly": monthly(merged, tariff) if merged else [],
        "crews": cat["crews"],
    }


def plant_analytics(plant: SolarPlant) -> dict[str, Any]:
    entry = fixtures.plant_entry(plant)
    tariff = fixtures.catalog()["tariff_sum_per_kwh"]
    rows = fixtures.daily(entry["key"])
    hist = fixtures.history(entry["key"])
    return {
        "is_demo": True,
        "summary": plant_summary(plant, entry, tariff),
        "monthly": monthly(rows, tariff),
        "daily": rows[-30:],
        "cleanings": hist["cleanings"],
        "outages": hist["outages"],
    }


def scada_series(plant: SolarPlant, day: str | None) -> dict[str, Any]:
    entry = fixtures.plant_entry(plant)
    days = fixtures.intraday(entry["key"])
    cat = fixtures.catalog()
    day = day or cat["period"]["demo_day"]
    if day not in days:
        raise NotFoundError(f"Ряд SCADA за {day}")
    fault = cat["demo_fault"]
    return {
        "is_demo": True,
        "plant_id": plant.id,
        "day": day,
        "days": sorted(days),
        "step_minutes": 15,
        "inverters": entry["inverters"],
        "block_kw": entry["block_kw"],
        "demo_fault": fault if fault["plant"] == entry["key"] and day == cat["period"]["demo_day"] else None,
        "rows": days[day],
    }
