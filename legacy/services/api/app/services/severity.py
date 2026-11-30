"""Configurable severity rules (app/core/severity_rules.json).

Severity depends on the defect class and measurements derived from the image (panel area
fraction; simulated ΔT for thermal). Model confidence is stored separately and only decides
whether the record needs engineer review.
"""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.models.enums import DefectSeverity, DefectStatus, DefectType

RULES_PATH = Path(__file__).resolve().parents[1] / "core" / "severity_rules.json"


@lru_cache
def load_rules() -> dict:
    return json.loads(RULES_PATH.read_text())


def map_class(modality: str, class_name: str) -> DefectType | None:
    name = load_rules()["class_map"].get(modality, {}).get(class_name)
    return DefectType(name) if name else None


@dataclass(frozen=True)
class SeverityResult:
    severity: DefectSeverity
    metric: str
    value: float
    status: DefectStatus


def classify(defect_type: DefectType, measurements: dict[str, float], confidence: float) -> SeverityResult:
    rules = load_rules()
    rule = rules["rules"][defect_type.value]
    metric = rule["metric"]
    value = float(measurements.get(metric) or 0.0)
    severity = rule["default"]
    for threshold, level in rule["thresholds"]:
        if value >= threshold:
            severity = level
            break
    status = DefectStatus.UNDER_REVIEW if confidence < rules["review_confidence_below"] else DefectStatus.OPEN
    return SeverityResult(DefectSeverity(severity), metric, round(value, 4), status)


# Russian names of the measurements used by the severity rules (shown in defect descriptions).
METRIC_LABELS = {
    "delta_t_c": ("ΔT (смоделированная)", " °C"),
    "panel_area_fraction": ("доля площади панели", ""),
}


def describe_rule(result: SeverityResult) -> str:
    name, unit = METRIC_LABELS.get(result.metric, (result.metric, ""))
    return f"Правило критичности: {name} = {result.value}{unit}"
