"""12-month inspection history: panel condition dynamics normal -> anomaly -> repaired.

- Dec 2025 - Oct 2026: one planned inspection per month. Each finds the anomalies that appeared since
  the previous one; every finding gets an O&M work order, a crew and a repair date, so all of
  them are resolved by the end of October.
- Nov 2026: the planned inspection reports the panels' CURRENT simulated ground truth (the same
  ``simulated_condition`` the 3D twin renders), so history, twin colours and drone findings agree.
  These stay open. The demo panel (catalog.DEMO_FAULT) is left out: its hotspot appears only on
  the demo day and is found by the drone in the demo scenario.
"""

import random
from datetime import date, timedelta

from .catalog import DEMO_FAULT, PERIOD_START, Plant


def _load_simulation():
    """Ground truth comes from solar_mock.simulation (a copy of the former API module, stdlib only)."""
    from .simulation import simulated_condition

    return simulated_condition


GT_TYPE = {
    "SOILING": "SOILING",
    "HOTSPOT": "HOTSPOT",
    "PARTIAL_SHADING": "PARTIAL_SHADING",
    "SURFACE_DAMAGE": "VISIBLE_MECHANICAL_DAMAGE",
}

# (type, weight in winter, weight in summer)
HISTORY_TYPES = [
    ("SOILING", 2, 6),
    ("DUST_OR_SAND", 1, 4),
    ("HOTSPOT", 2, 4),
    ("UNEVEN_HEATING", 1, 2),
    ("PARTIAL_SHADING", 2, 1),
    ("SURFACE_CRACK", 1, 1),
    ("VISIBLE_MECHANICAL_DAMAGE", 1, 1),
    ("FRAME_OR_MOUNT_DAMAGE", 1, 1),
]

TITLE = {
    "SOILING": "Загрязнение",
    "DUST_OR_SAND": "Пыль / песок",
    "HOTSPOT": "Перегрев (горячая точка)",
    "UNEVEN_HEATING": "Неравномерный нагрев",
    "PARTIAL_SHADING": "Частичное затенение",
    "SURFACE_CRACK": "Трещина стекла",
    "VISIBLE_MECHANICAL_DAMAGE": "Механическое повреждение",
    "FRAME_OR_MOUNT_DAMAGE": "Повреждение рамы / крепления",
}

PRIORITY = {"CRITICAL": "URGENT", "HIGH": "HIGH", "MEDIUM": "MEDIUM", "LOW": "LOW"}
REPAIR_DAYS = {"CRITICAL": (1, 3), "HIGH": (2, 6), "MEDIUM": (4, 12), "LOW": (6, 18)}

# Share of the block's output lost while the defect is open (demo assumption, see README).
LOSS_FRACTION = {
    "HOTSPOT": {"LOW": 0.002, "MEDIUM": 0.006, "HIGH": 0.015, "CRITICAL": 0.04},
    "UNEVEN_HEATING": 0.005,
    "SOILING": 0.008,
    "DUST_OR_SAND": 0.006,
    "PARTIAL_SHADING": 0.004,
    "SURFACE_CRACK": 0.010,
    "VISIBLE_MECHANICAL_DAMAGE": 0.012,
    "FRAME_OR_MOUNT_DAMAGE": 0.003,
}


def loss_fraction(defect_type: str, severity: str) -> float:
    v = LOSS_FRACTION[defect_type]
    return v[severity] if isinstance(v, dict) else v


def hotspot_severity(delta_t: float) -> str:
    return "LOW" if delta_t < 10 else "MEDIUM" if delta_t < 20 else "HIGH" if delta_t < 40 else "CRITICAL"


def _severity(rng: random.Random, kind: str) -> tuple[str, dict]:
    if kind == "HOTSPOT":
        dt = round(rng.uniform(6, 45), 1)
        return hotspot_severity(dt), {"delta_t_c": dt}
    if kind == "UNEVEN_HEATING":
        dt = round(rng.uniform(4, 15), 1)
        return ("LOW" if dt < 8 else "MEDIUM"), {"delta_t_c": dt}
    if kind in ("SOILING", "DUST_OR_SAND"):
        area = round(rng.uniform(0.08, 0.45), 2)
        return ("LOW" if area < 0.15 else "MEDIUM" if area < 0.35 else "HIGH"), {"area_fraction": area}
    if kind == "PARTIAL_SHADING":
        return rng.choice(["LOW", "LOW", "MEDIUM"]), {}
    if kind == "SURFACE_CRACK":
        return rng.choice(["HIGH", "CRITICAL"]), {}
    if kind == "VISIBLE_MECHANICAL_DAMAGE":
        return rng.choice(["MEDIUM", "HIGH", "HIGH"]), {}
    return rng.choice(["LOW", "MEDIUM"]), {}


def _month_add(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    return date(d.year + y, m + 1, 1)


def _panel_code(row: str, col: int) -> str:
    return f"PANEL-{row}{col:02d}"


def _finding(rng, plant: Plant, kind, severity, extra, panel, onset, detected, resolve: bool) -> dict:
    lo, hi = REPAIR_DAYS[severity]
    task_created = detected
    finding = {
        "panel": panel,
        "block": panel[6],
        "type": kind,
        "title": TITLE[kind],
        "severity": severity,
        "measurements": extra,
        "onset": onset.isoformat(),
        "detected": detected.isoformat(),
        "loss_fraction": loss_fraction(kind, severity),
    }
    task = {"priority": PRIORITY[severity], "crew": plant.crew if kind not in ("SOILING", "DUST_OR_SAND") else "CLN-1", "created": task_created.isoformat()}
    if resolve:
        done = detected + timedelta(days=rng.randint(lo, hi))
        finding.update(status="RESOLVED", resolved=done.isoformat())
        task.update(status="COMPLETED", completed=done.isoformat(), due=(detected + timedelta(days=hi)).isoformat())
    else:
        finding.update(status="IN_REPAIR" if severity in ("CRITICAL", "HIGH") else "OPEN", resolved=None)
        task.update(
            status="IN_PROGRESS" if severity in ("CRITICAL", "HIGH") else rng.choice(["OPEN", "ASSIGNED"]),
            completed=None,
            due=(detected + timedelta(days=hi)).isoformat(),
        )
    finding["task"] = task
    return finding


def generate_history(plant: Plant, rng: random.Random, season_of) -> dict:
    simulated_condition = _load_simulation()
    inspections = []
    prev_date = PERIOD_START - timedelta(days=20)
    for m in range(11):  # Dec 2025 .. Oct 2026, all findings resolved
        month = _month_add(PERIOD_START, m)
        when = month + timedelta(days=rng.randint(8, 15))
        s = season_of(when)
        kinds, weights = zip(*[(k, w0 + (w1 - w0) * s) for k, w0, w1 in HISTORY_TYPES], strict=True)
        n_new = max(0, round(rng.gauss(0.035 * plant.blocks * plant.panels_per_row, 1.2)))
        used: set[str] = set()
        findings = []
        for _ in range(n_new):
            row = rng.choice(plant.block_labels)
            panel = _panel_code(row, rng.randint(1, plant.panels_per_row))
            if panel in used:
                continue
            used.add(panel)
            kind = rng.choices(kinds, weights=weights, k=1)[0]
            severity, extra = _severity(rng, kind)
            span = max(1, (when - prev_date).days - 1)
            onset = prev_date + timedelta(days=rng.randint(1, span))
            findings.append(_finding(rng, plant, kind, severity, extra, panel, onset, when, resolve=True))
        inspections.append({"date": when.isoformat(), "kind": "PLANNED", "findings": sorted(findings, key=lambda f: f["panel"])})
        prev_date = when

    # November: current simulated ground truth, left open.
    when = date(2026, 11, 12)
    findings = []
    for row in plant.block_labels:
        for c in range(1, plant.panels_per_row + 1):
            panel = _panel_code(row, c)
            if plant.key == DEMO_FAULT["plant"] and panel == DEMO_FAULT["panel"]:
                continue
            gt = simulated_condition(plant.sim_seed, panel, plant.defect_rate)["defects"]
            if not gt:
                continue
            d = gt[0]
            kind = GT_TYPE[d["type"]]
            if kind == "HOTSPOT":
                severity, extra = hotspot_severity(d["intensity"]), {"delta_t_c": d["intensity"]}
            elif kind == "SOILING":
                area = round(d["size"] ** 2 * 4, 2)
                severity, extra = ("MEDIUM" if area >= 0.15 else "LOW"), {"area_fraction": min(area, 0.5)}
            elif kind == "PARTIAL_SHADING":
                severity, extra = "LOW", {}
            else:
                severity, extra = "HIGH", {}
            onset = date(2026, 10, 15) + timedelta(days=rng.randint(0, 25))
            findings.append(_finding(rng, plant, kind, severity, extra, panel, onset, when, resolve=False))
    inspections.append({"date": when.isoformat(), "kind": "PLANNED", "findings": findings})
    return {"inspections": inspections}
