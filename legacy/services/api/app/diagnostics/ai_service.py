"""Diagnostics provider backed by the independent AI inference service (YOLO, synthetic-data trained).

Used for manually uploaded inspection images. Drone-mission captures use the same AI client in
``app.services.captures`` (they additionally need panel association).
"""

from app.diagnostics.base import Detection, DiagnosticsProvider, ImageInput, ProviderUnavailableError
from app.diagnostics.catalog import CATALOG
from app.models.enums import ImageType
from app.services import severity as severity_rules
from app.services.ai_client import AIServiceError, AIServiceUnavailable, get_ai_client


class AIServiceDiagnosticsProvider(DiagnosticsProvider):
    name = "ai_service"
    version = "1"
    is_simulated = False
    supported_image_types = frozenset({ImageType.RGB, ImageType.THERMAL})

    def disclaimer(self) -> str:
        return (
            "Обнаружения получены моделями YOLO, обученными только на синтетических данных. Перед "
            "эксплуатационным применением их нужно проверить на реальных снимках."
        )

    def analyze(self, image: ImageInput) -> list[Detection]:
        modality = "thermal" if image.image_type is ImageType.THERMAL else "rgb"
        try:
            response = get_ai_client().detect(image.data, modality)
        except (AIServiceUnavailable, AIServiceError) as exc:
            raise ProviderUnavailableError(str(exc)) from exc
        width, height = response.get("image_size") or [image.width or 1, image.height or 1]
        best: dict = {}
        for det in response.get("detections", []):
            defect_type = severity_rules.map_class(modality, det["class_name"])
            if defect_type and (defect_type not in best or det["confidence"] > best[defect_type]["confidence"]):
                best[defect_type] = det
        model = response.get("model", {})
        detections = []
        for defect_type, det in best.items():
            x0, y0, x1, y1 = det["bbox"]
            m = det.get("measurements") or {}
            measurements = {
                # Whole image is the reference area for manual uploads (no panel geometry known).
                "panel_area_fraction": ((x1 - x0) * (y1 - y0)) / max(1, width * height),
                "delta_t_c": (m.get("max_temp_c") or 0) - (m.get("median_temp_c") or 0) if m.get("max_temp_c") is not None else 0.0,
            }
            sev = severity_rules.classify(defect_type, measurements, det["confidence"])
            detections.append(
                Detection(
                    defect_type=defect_type,
                    severity=sev.severity,
                    title=f"{CATALOG[defect_type].label} (ИИ)",
                    description=(
                        f"Обнаружено моделью {model.get('name', 'model')} v{model.get('version', '?')} "
                        f"(обучена только на синтетических данных). {severity_rules.describe_rule(sev)}."
                    ),
                    recommendation=CATALOG[defect_type].recommendation,
                    confidence=round(float(det["confidence"]), 4),
                    bounding_box={"x": int(x0), "y": int(y0), "width": max(1, int(x1 - x0)), "height": max(1, int(y1 - y0))},
                )
            )
        return detections
