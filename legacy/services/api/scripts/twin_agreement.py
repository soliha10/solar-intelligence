"""Per-class agreement between the AI model and the simulated ground truth on one drone mission.

For every panel the drone inspected, compares the defect classes the AI pipeline stored
(detection_source=AI_MODEL) with the panel's simulated ground truth (app/twin/simulation.py).
Panel-level counts per class: TP (both), FP (model only), FN (ground truth only).

    .venv/bin/python -m scripts.twin_agreement --mission-id 1 [--out ../../services/ai/models/twin_agreement.json]
"""

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models import Defect, DroneMission, Inspection, MissionWaypoint
from app.models.enums import DetectionSource, WaypointKind
from app.twin.simulation import simulated_condition

GT_TO_TYPE = {"SOILING": "SOILING", "HOTSPOT": "HOTSPOT", "PARTIAL_SHADING": "PARTIAL_SHADING", "SURFACE_DAMAGE": "SURFACE_CRACK"}


def agreement(mission_id: int) -> dict:
    with SessionLocal() as db:
        mission = db.get(DroneMission, mission_id)
        plant = mission.plant
        inspection = db.scalar(select(Inspection).where(Inspection.mission_id == mission.id))
        wps = db.scalars(select(MissionWaypoint).where(MissionWaypoint.mission_id == mission.id, MissionWaypoint.kind == WaypointKind.INSPECT)).all()
        found: dict[int, set[str]] = {}
        for d in db.scalars(select(Defect).where(Defect.inspection_id == inspection.id, Defect.detection_source == DetectionSource.AI_MODEL)):
            found.setdefault(d.panel_id, set()).add(d.defect_type.value)
        classes = sorted(set(GT_TO_TYPE.values()))
        stats = {c: {"tp": 0, "fp": 0, "fn": 0} for c in classes}
        panels = []
        for wp in wps:
            p = wp.panel
            gt = {GT_TO_TYPE[x["type"]] for x in simulated_condition(plant.sim_seed, p.code, plant.sim_defect_rate)["defects"]}
            ai = found.get(p.id, set())
            for c in classes:
                if c in gt and c in ai:
                    stats[c]["tp"] += 1
                elif c in ai:
                    stats[c]["fp"] += 1
                elif c in gt:
                    stats[c]["fn"] += 1
            other = sorted(ai - set(classes))
            panels.append({"panel": p.code, "ground_truth": sorted(gt), "model": sorted(ai), "other_model_classes": other})
        for s in stats.values():
            s["precision"] = round(s["tp"] / (s["tp"] + s["fp"]), 3) if s["tp"] + s["fp"] else None
            s["recall"] = round(s["tp"] / (s["tp"] + s["fn"]), 3) if s["tp"] + s["fn"] else None
        exact = sum(1 for p in panels if set(p["ground_truth"]) == set(p["model"]))
        return {
            "mission": mission.code,
            "plant": plant.name,
            "rows": mission.rows,
            "panels": len(panels),
            "panels_exact_match": exact,
            "per_class": stats,
            "per_panel": panels,
            "level": "panel (class present / absent), not box IoU",
            "evaluated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "synthetic_only": True,
        }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--mission-id", type=int, required=True)
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    result = agreement(a.mission_id)
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if a.out:
        a.out.write_text(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
