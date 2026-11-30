"""Load the 12-month DEMO inspection history (data/mock/history.json) into the database.

Every defect is stored with ``detection_source = DEMO`` and no confidence score: these findings
were not produced by a model. Work orders carry the crew from the demo crew catalog.
"""

from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.demo import fixtures
from app.models import Defect, Inspection, MaintenanceTask, SolarPanel, SolarPlant
from app.models.enums import (
    DefectSeverity,
    DefectStatus,
    DefectType,
    DetectionSource,
    ImageType,
    InspectionStatus,
    InspectionType,
    PanelInspectionStatus,
    TaskPriority,
    TaskStatus,
)
from app.services.plants import point_wkt
from app.services.twin import recompute_condition
from app.twin import geometry

MONTHS_RU = ("январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь")
THERMAL_TYPES = {"HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"}
RECOMMENDATION = {
    "HOTSPOT": "Проверить модуль и байпасные диоды тепловизором вблизи, при подтверждении заменить модуль.",
    "UNEVEN_HEATING": "Проверить соединения и диоды, повторная ИК-съёмка через 2 недели.",
    "SOILING": "Включить блок в ближайший цикл очистки.",
    "DUST_OR_SAND": "Включить блок в ближайший цикл очистки.",
    "PARTIAL_SHADING": "Устранить источник затенения (растительность, конструкции).",
    "SURFACE_CRACK": "Заменить модуль, проверить крепления соседних модулей.",
    "VISIBLE_MECHANICAL_DAMAGE": "Осмотр бригадой, при повреждении стекла заменить модуль.",
    "FRAME_OR_MOUNT_DAMAGE": "Подтянуть или заменить крепления рамы.",
}


def _at(day: str, hour: int) -> datetime:
    return datetime.combine(date.fromisoformat(day), time(hour), tzinfo=UTC) - timedelta(hours=5)


def load_history(db: Session, plant: SolarPlant, user_id: int | None) -> int:
    entry = fixtures.plant_entry(plant)
    panels = {p.code: p for p in db.scalars(select(SolarPanel).where(SolarPanel.plant_id == plant.id))}
    count = 0
    last_day = None
    for insp in fixtures.history(entry["key"])["inspections"]:
        d = date.fromisoformat(insp["date"])
        inspection = Inspection(
            plant_id=plant.id,
            title=f"Плановая инспекция · {MONTHS_RU[d.month - 1]} {d.year}",
            description="ДЕМО-ДАННЫЕ: история инспекций сгенерирована services/mock (seed 42).",
            inspection_type=InspectionType.RGB_AND_THERMAL,
            inspection_date=d,
            status=InspectionStatus.COMPLETED,
            total_images=0,
            total_defects=len(insp["findings"]),
            created_by=user_id,
            completed_at=_at(insp["date"], 17),
            created_at=_at(insp["date"], 8),
        )
        db.add(inspection)
        db.flush()
        for f in insp["findings"]:
            panel = panels.get(f["panel"])
            lat, lon = geometry.offset_to_latlon(plant.latitude, plant.longitude, panel.pos_x, panel.pos_z) if panel else (plant.latitude, plant.longitude)
            detected = _at(f["detected"], 12)
            extra = ", ".join(f"{k} = {v}" for k, v in f["measurements"].items())
            defect = Defect(
                inspection_id=inspection.id,
                plant_id=plant.id,
                panel_id=panel.id if panel else None,
                panel_identifier=f["panel"],
                defect_type=DefectType(f["type"]),
                title=f"{f['title']} · {f['panel']}",
                description=f"ДЕМО-ДАННЫЕ: исторический дефект (появление {f['onset']}){'; ' + extra if extra else ''}.",
                severity=DefectSeverity(f["severity"]),
                confidence_score=None,
                detection_source=DetectionSource.DEMO,
                status=DefectStatus(f["status"]),
                recommendation=RECOMMENDATION.get(f["type"]),
                image_type=ImageType.THERMAL if f["type"] in THERMAL_TYPES else ImageType.RGB,
                latitude=round(lat, 7),
                longitude=round(lon, 7),
                location=point_wkt(lat, lon),
                panel_u=0.5,
                panel_v=0.5,
                created_at=detected,
                updated_at=_at(f["resolved"], 15) if f["resolved"] else detected,
            )
            db.add(defect)
            db.flush()
            t = f["task"]
            db.add(MaintenanceTask(
                plant_id=plant.id,
                defect_id=defect.id,
                title=f"{f['panel']}: {f['title']}",
                description="ДЕМО-ДАННЫЕ: заявка O&M из истории.",
                priority=TaskPriority(t["priority"]),
                status=TaskStatus(t["status"]),
                crew=t["crew"],
                due_date=date.fromisoformat(t["due"]),
                completed_at=_at(t["completed"], 15) if t["completed"] else None,
                resolution_notes="Выполнено бригадой, дефект устранён (демо)." if t["completed"] else None,
                created_by=user_id,
                created_at=detected + timedelta(minutes=2),
                updated_at=_at(t["completed"], 15) if t["completed"] else detected + timedelta(minutes=2),
            ))
            count += 1
        last_day = insp["date"]
    db.flush()
    for panel in panels.values():
        panel.inspection_status = PanelInspectionStatus.INSPECTED
        panel.last_inspected_at = _at(last_day, 12) if last_day else None
        recompute_condition(db, panel)
    db.flush()
    return count
