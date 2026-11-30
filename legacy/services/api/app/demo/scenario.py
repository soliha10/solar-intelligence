"""60-second demo scenario (Демо-режим): SCADA anomaly -> automatic mission -> defect -> work order -> report.

Runs in a background thread and uses the real services (SCADA anomaly, missions, telemetry, tasks,
PDF report), so the dashboard reacts exactly as it does in operation. Two differences, both
labelled in the UI:

- the mission is flown by the server along its real waypoints (not by apps/drone-sim, which is not
  told about it), so the scenario fits in 60 s without a browser-side simulator;
- the defect comes from the panel's SIMULATED ground truth (detection_source=DEMO, no confidence),
  not from the AI model.
"""

import logging
import math
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.errors import ConflictError, NotFoundError
from app.demo import fixtures
from app.demo.history_seed import RECOMMENDATION
from app.models import Defect, DroneMission, Inspection, MaintenanceTask, MissionWaypoint, SolarPlant, User
from app.models.enums import (
    DefectSeverity,
    DefectStatus,
    DefectType,
    DetectionSource,
    ImageType,
    PanelInspectionStatus,
    TaskStatus,
    WaypointKind,
    WaypointStatus,
)
from app.schemas.twin import TelemetryIn
from app.services import missions as mission_service
from app.services import reports as report_service
from app.services.captures import _auto_tasks
from app.services.plants import point_wkt
from app.services.twin import panel_read_fresh, recompute_condition
from app.twin import geometry
from app.twin.simulation import simulated_condition
from app.websocket.events import emit

logger = logging.getLogger(__name__)

DURATION_S = 60.0
# (start second, step id, title shown in the dashboard timeline)
STEPS = [
    (0.0, "scada", "SCADA: мониторинг генерации"),
    (8.0, "anomaly", "Падение мощности инвертора"),
    (10.0, "mission", "Автоматическая миссия"),
    (12.0, "flight", "Облёт ряда дроном"),
    (40.0, "landed", "Посадка в DJI Dock 3"),
    (44.0, "task", "Заявка передана бригаде"),
    (50.0, "report", "Отчёт сформирован"),
    (58.0, "done", "Итог"),
]
FLIGHT = (12.0, 39.0)
GT_TYPE = {"SOILING": "SOILING", "HOTSPOT": "HOTSPOT", "PARTIAL_SHADING": "PARTIAL_SHADING", "SURFACE_DAMAGE": "VISIBLE_MECHANICAL_DAMAGE"}

TITLE_RU = {"SOILING": "Загрязнение", "PARTIAL_SHADING": "Частичное затенение", "VISIBLE_MECHANICAL_DAMAGE": "Механическое повреждение"}

_lock = threading.Lock()
_state: dict[str, Any] = {"running": False}


def status() -> dict[str, Any]:
    with _lock:
        out = dict(_state)
    if out.get("running") and out.get("started_mono") is not None:
        out["elapsed_s"] = round((time.monotonic() - out["started_mono"]) * out.get("speed", 1.0), 1)
    out.pop("started_mono", None)
    return out


def _demo_plant(db) -> tuple[SolarPlant, dict]:
    fault = fixtures.catalog()["demo_fault"]
    entry = next(p for p in fixtures.catalog()["plants"] if p["key"] == fault["plant"])
    plant = db.scalar(select(SolarPlant).where(SolarPlant.name == entry["name"]))
    if plant is None:
        raise NotFoundError("Демо-СЭС (запустите: python -m app.seed --reset)")
    return plant, entry


def start(db, user: User, *, speed: float | None = None, background: bool = True) -> dict[str, Any]:
    if get_settings().environment == "production":
        raise ConflictError("Демо-режим отключён в production")
    if not fixtures.available():
        raise NotFoundError("Демо-данные (data/mock)")
    plant, _ = _demo_plant(db)
    active = mission_service.active_mission(db, plant.id)
    if active is not None:
        raise ConflictError(f"Миссия {active.code} уже выполняется на этой СЭС")
    speed = speed or float(get_settings().demo_scenario_speed)
    with _lock:
        if _state.get("running"):
            raise ConflictError("Демо-сценарий уже запущен")
        _state.clear()
        _state.update(running=True, plant_id=plant.id, speed=speed, step=None, started_at=datetime.now(UTC).isoformat(),
                      started_mono=time.monotonic(), duration_s=DURATION_S, result=None, error=None)
    runner = Scenario(plant.id, user.id, speed)
    if background:
        threading.Thread(target=runner.run_safe, name="demo-scenario", daemon=True).start()
    else:
        runner.run_safe()
    return {**status(), "steps": [{"t": t, "id": s, "title": title} for t, s, title in STEPS]}


class Scenario:
    def __init__(self, plant_id: int, user_id: int, speed: float, sleep: Callable[[float], None] = time.sleep) -> None:
        self.plant_id, self.user_id, self.speed, self._sleep = plant_id, user_id, speed, sleep
        self.t0 = time.monotonic()
        self.result: dict[str, Any] = {}

    # --- timing ------------------------------------------------------------------------
    def now(self) -> float:
        return (time.monotonic() - self.t0) * self.speed

    def wait_until(self, t: float) -> None:
        delay = (t - self.now()) / self.speed
        if delay > 0:
            self._sleep(delay)

    def step(self, db, step_id: str, detail: dict | None = None) -> None:
        t, _, title = next(s for s in STEPS if s[1] == step_id)
        self.wait_until(t)
        with _lock:
            _state["step"] = step_id
        emit(db, "demo.step", {"step": step_id, "index": [s[1] for s in STEPS].index(step_id), "t": t, "title": title,
                               "duration_s": DURATION_S, "detail": detail or {}}, plant_id=self.plant_id)
        db.commit()

    # --- run ---------------------------------------------------------------------------
    def run_safe(self) -> None:
        try:
            self.run()
        except Exception as exc:  # noqa: BLE001 - report any failure to the UI and keep the API alive
            logger.exception("demo scenario failed")
            with _lock:
                _state.update(running=False, error=str(exc))
            with SessionLocal() as db:
                emit(db, "demo.failed", {"error": str(exc)}, plant_id=self.plant_id)
                db.commit()
        else:
            with _lock:
                _state.update(running=False, step="done", result=self.result)
        finally:
            if self.result.get("mission_id"):
                mission_service.SERVER_FLOWN.discard(self.result["mission_id"])

    def run(self) -> None:
        from app.api.v1.scada import report_anomaly  # local import: api module imports services

        cat = fixtures.catalog()
        fault = cat["demo_fault"]
        with SessionLocal() as db:
            user = db.get(User, self.user_id)
            plant = db.get(SolarPlant, self.plant_id)
            entry = fixtures.plant_entry(plant)
            day = cat["period"]["demo_day"]
            rows = fixtures.intraday(entry["key"])[day]
            hit = next(r for r in rows if r["time"] >= fault["from"])
            ref = next(i for i in entry["inverters"] if i != fault["inverter"])
            self.step(db, "scada", {"day": day, "inverter": fault["inverter"], "fault_from": fault["from"]})

            expected = hit[ref]  # same-size neighbouring inverter = expected output for this irradiance
            self.step(db, "anomaly", {"inverter": fault["inverter"], "time": hit["time"], "expected_kw": expected,
                                      "actual_kw": hit[fault["inverter"]]})
            drop, mission = report_anomaly(
                db, plant, fault["inverter"], expected, hit[fault["inverter"]], f"{day}T{hit['time']}:00+05:00", user,
                notify_drone_sim=False,
            )
            self.result.update(drop_pct=drop, mission_code=mission.code, mission_id=mission.id)
            self.step(db, "mission", {"mission_id": mission.id, "mission_code": mission.code, "rows": mission.rows})

            self.wait_until(STEPS[3][0])
            mission_service.apply_action(db, mission.id, "start", user)
            self.step(db, "flight", {"mission_id": mission.id})
            self.fly(db, mission.id, user, entry)

            mission_service.apply_action(db, mission.id, "complete", user)
            self.step(db, "landed", {"mission_id": mission.id, "defects": len(self.result.get("defects", []))})

            self.wait_until(44.0)
            task_ids = self.assign_tasks(db, entry["crew"])
            self.step(db, "task", {"task_ids": task_ids, "crew": fixtures.crew(entry["crew"])})

            self.wait_until(50.0)
            inspection = db.scalar(select(Inspection).where(Inspection.mission_id == mission.id))
            report = report_service.generate_report(db, inspection.id, user)
            emit(db, "report.created", {"id": report.id, "report_number": report.report_number, "inspection_id": inspection.id,
                                        "defect_count": report.defect_count}, plant_id=plant.id)
            db.commit()
            self.result.update(report_id=report.id, report_number=report.report_number, inspection_id=inspection.id)
            self.step(db, "report", {"report_id": report.id, "report_number": report.report_number})

            self.result["estimate"] = self.loss_estimate(rows, fault, entry, cat["tariff_sum_per_kwh"])
            self.step(db, "done", self.result)

    # --- flight along the real waypoints ------------------------------------------------
    def fly(self, db, mission_id: int, user: User, entry: dict) -> None:
        wps = list(db.scalars(select(MissionWaypoint).where(MissionWaypoint.mission_id == mission_id).order_by(MissionWaypoint.seq)))
        pts = [(w.x, w.y, w.z) for w in wps]
        seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
        total = sum(seg) or 1.0
        cum = [0.0]
        for s in seg:
            cum.append(cum[-1] + s)
        t_start, t_end = FLIGHT
        inspected = 0
        done: set[int] = set()
        tick = 0.5
        t = t_start
        while True:
            self.wait_until(t)
            frac = min(1.0, (t - t_start) / (t_end - t_start))
            dist = frac * total
            i = max(0, min(len(seg) - 1, next((k for k in range(len(seg)) if cum[k + 1] >= dist), len(seg) - 1)))
            local = (dist - cum[i]) / seg[i] if seg[i] else 1.0
            pos = [pts[i][a] + (pts[i + 1][a] - pts[i][a]) * local for a in range(3)]
            nxt = pts[i + 1]
            heading = math.degrees(math.atan2(nxt[0] - pts[i][0], nxt[2] - pts[i][2])) if seg[i] else 0.0
            for w in wps[: i + 1 if local < 1 else i + 2]:
                if w.kind is WaypointKind.INSPECT and w.id not in done:
                    done.add(w.id)
                    inspected += 1
                    self.inspect(db, mission_id, w, user, inspected)
            mission_service.record_telemetry(db, mission_id, TelemetryIn(
                waypoint_seq=wps[min(i + 1, len(wps) - 1)].seq, position=pos, heading_deg=round(heading % 360 - 180, 1),
                altitude=round(pos[1], 1), speed=0.0 if frac >= 1 else 6.0, battery_pct=round(96 - 14 * frac, 1),
                scanned_panels=inspected,
            ))
            if frac >= 1:
                break
            t += tick

    def inspect(self, db, mission_id: int, wp: MissionWaypoint, user: User, inspected: int) -> None:
        mission = db.get(DroneMission, mission_id)
        plant = mission.plant
        panel = wp.panel
        wp.status = WaypointStatus.CAPTURED
        panel.inspection_status = PanelInspectionStatus.INSPECTED
        panel.last_inspected_at = datetime.now(UTC)
        mission.scanned_panels = inspected
        inspection = db.scalar(select(Inspection).where(Inspection.mission_id == mission.id))
        gt = simulated_condition(plant.sim_seed, panel.code, plant.sim_defect_rate)["defects"]
        new = []
        if gt:
            d = gt[0]
            kind = GT_TYPE[d["type"]]
            if kind == "HOTSPOT":
                dt = d["intensity"]
                severity = DefectSeverity.LOW if dt < 10 else DefectSeverity.MEDIUM if dt < 20 else DefectSeverity.HIGH if dt < 40 else DefectSeverity.CRITICAL
                title, desc = "Перегрев (горячая точка)", f"ΔT +{dt:.0f} °C"
            else:
                severity, title, desc = DefectSeverity.MEDIUM, TITLE_RU.get(kind, kind), ""
            lat, lon = geometry.offset_to_latlon(plant.latitude, plant.longitude, panel.pos_x, panel.pos_z)
            exists = db.scalar(select(Defect).where(Defect.inspection_id == inspection.id, Defect.panel_id == panel.id))
            if exists is None:
                defect = Defect(
                    inspection_id=inspection.id, plant_id=plant.id, panel_id=panel.id, panel_identifier=panel.code,
                    defect_type=DefectType(kind), title=f"{title} · {panel.code}", severity=severity,
                    description=f"Демо-сценарий: дефект из симулированной разметки цифрового двойника (не модель ИИ). {desc}".strip(),
                    confidence_score=None, detection_source=DetectionSource.DEMO, status=DefectStatus.OPEN,
                    recommendation=RECOMMENDATION.get(kind), image_type=ImageType.THERMAL if kind == "HOTSPOT" else ImageType.RGB,
                    latitude=round(lat, 7), longitude=round(lon, 7), location=point_wkt(lat, lon),
                    panel_u=d.get("u", 0.5), panel_v=d.get("v", 0.5),
                )
                db.add(defect)
                db.flush()
                new.append(defect)
        db.flush()
        recompute_condition(db, panel)
        mission.defects_found = db.scalar(select(func.count(Defect.id)).where(Defect.inspection_id == inspection.id)) or 0
        for d in new:
            emit(db, "defect.created", {
                "id": d.id, "panel_id": panel.id, "panel_code": panel.code, "defect_type": d.defect_type, "title": d.title,
                "severity": d.severity, "status": d.status, "confidence_score": None, "detection_source": d.detection_source,
                "image_type": d.image_type, "panel_u": d.panel_u, "panel_v": d.panel_v, "inspection_id": d.inspection_id,
                "mission_id": mission.id, "created_at": d.created_at,
            }, plant_id=plant.id)
            self.result.setdefault("defects", []).append({"id": d.id, "panel_code": panel.code, "title": d.title, "severity": d.severity.value})
        for task in _auto_tasks(db, mission, panel, new, user):
            emit(db, "task.created", {
                "id": task.id, "title": task.title, "priority": task.priority, "status": task.status, "defect_id": task.defect_id,
                "panel_code": panel.code, "mission_id": mission.id, "created_at": task.created_at,
            }, plant_id=plant.id)
            self.result.setdefault("task_ids", []).append(task.id)
        emit(db, "panel.updated", panel_read_fresh(db, panel), plant_id=plant.id)
        mission_service._status_event(db, mission)  # progress and defect count for the dashboard mission panel
        db.commit()

    def assign_tasks(self, db, crew: str) -> list[int]:
        ids = self.result.get("task_ids", [])
        for task in db.scalars(select(MaintenanceTask).where(MaintenanceTask.id.in_(ids))):
            task.status, task.crew = TaskStatus.ASSIGNED, crew
            emit(db, "task.updated", {"id": task.id, "status": task.status, "crew": crew, "priority": task.priority,
                                      "title": task.title}, plant_id=self.plant_id)
        db.commit()
        return ids

    @staticmethod
    def loss_estimate(rows: list[dict], fault: dict, entry: dict, tariff: float) -> dict[str, Any]:
        """kWh lost on the demo day by the faulty inverter vs its neighbours, and the cost of 30 days unrepaired."""
        others = [i for i in entry["inverters"] if i != fault["inverter"]]
        lost = sum(max(0.0, sum(r[i] for i in others) / len(others) - r[fault["inverter"]]) * 0.25 for r in rows if r["time"] >= fault["from"])
        full_day = lost / max(1e-6, sum(sum(r[i] for i in others) / len(others) * 0.25 for r in rows if r["time"] >= fault["from"])) * \
            sum(sum(r[i] for i in others) / len(others) * 0.25 for r in rows)
        return {
            "lost_today_kwh": round(lost),
            "lost_per_day_kwh": round(full_day),
            "unrepaired_30d_kwh": round(full_day * 30),
            "unrepaired_30d_sum": round(full_day * 30 * tariff),
            "tariff_sum_per_kwh": tariff,
            "note": "Оценка по демо-модели SCADA, условный тариф",
        }
