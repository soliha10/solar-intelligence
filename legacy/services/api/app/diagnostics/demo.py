"""Deterministic DEMO diagnostics provider.

There is no dataset and no trained model in this MVP. This provider produces
*simulated* findings so the end-to-end product workflow can be demonstrated.

Rules (documented in docs/AI_DIAGNOSTICS.md):

* Selection is driven by the SHA-256 of the image bytes, so uploading the same
  file always produces the same result (repeatable demos).
* Only categories that match the image modality are produced: thermal images
  yield thermal scenarios, RGB images yield visual scenarios.
* Per image: hash % 4 == 0 -> no finding, == 3 -> two findings, otherwise one.
* Thermal bounding boxes are placed on the brightest region found with OpenCV;
  RGB boxes are placed on a deterministic grid cell. Neither is a real detection.
* ``confidence`` is always ``None`` - a simulation has no confidence.
"""

from dataclasses import dataclass

from app.diagnostics import preprocessing
from app.diagnostics.base import Detection, DiagnosticsProvider, ImageInput
from app.diagnostics.catalog import CATALOG
from app.models.enums import DefectSeverity, DefectType, ImageType

DEMO_DISCLAIMER = (
    "Демо-диагностика использует смоделированные результаты (симуляция). Они предназначены "
    "только для демонстрации продукта и не являются проверенными прогнозами ИИ."
)


@dataclass(frozen=True)
class DemoScenario:
    defect_type: DefectType
    severity: DefectSeverity
    title: str
    description: str


THERMAL_SCENARIOS: tuple[DemoScenario, ...] = (
    DemoScenario(
        DefectType.HOTSPOT,
        DefectSeverity.HIGH,
        "Смоделированный перегрев (горячая точка)",
        "Демо-сценарий: локальная область высокой интенсивности на ИК-снимке, как выглядела бы "
        "горячая точка на модуле.",
    ),
    DemoScenario(
        DefectType.UNEVEN_HEATING,
        DefectSeverity.MEDIUM,
        "Смоделированный неравномерный нагрев",
        "Демо-сценарий: неравномерное распределение температуры по модулю или стрингу.",
    ),
    DemoScenario(
        DefectType.ABNORMAL_THERMAL_ZONE,
        DefectSeverity.LOW,
        "Смоделированная аномальная тепловая зона",
        "Демо-сценарий: область, тепловая картина которой отличается от соседних модулей.",
    ),
)

RGB_SCENARIOS: tuple[DemoScenario, ...] = (
    DemoScenario(
        DefectType.DUST_OR_SAND,
        DefectSeverity.MEDIUM,
        "Смоделированное скопление пыли / песка",
        "Демо-сценарий: видимый слой пыли или песка на поверхности модуля.",
    ),
    DemoScenario(
        DefectType.PARTIAL_SHADING,
        DefectSeverity.LOW,
        "Смоделированное частичное затенение",
        "Демо-сценарий: часть массива выглядит затенённой на RGB-снимке.",
    ),
    DemoScenario(
        DefectType.VISIBLE_MECHANICAL_DAMAGE,
        DefectSeverity.CRITICAL,
        "Смоделированное механическое повреждение",
        "Демо-сценарий: видимое повреждение стекла или рамы модуля.",
    ),
    DemoScenario(
        DefectType.SOILING,
        DefectSeverity.LOW,
        "Смоделированное загрязнение",
        "Демо-сценарий: птичий помёт или пятна грязи на поверхности модуля.",
    ),
)

SCENARIOS: dict[ImageType, tuple[DemoScenario, ...]] = {
    ImageType.THERMAL: THERMAL_SCENARIOS,
    ImageType.RGB: RGB_SCENARIOS,
}


class DemoDiagnosticsProvider(DiagnosticsProvider):
    name = "demo"
    version = "1.0.0"
    is_simulated = True
    supported_image_types = frozenset({ImageType.RGB, ImageType.THERMAL})

    def disclaimer(self) -> str:
        return DEMO_DISCLAIMER

    def analyze(self, image: ImageInput) -> list[Detection]:
        seed = int(image.sha256[:12], 16)
        count = {0: 0, 3: 2}.get(seed % 4, 1)
        if count == 0:
            return []

        scenarios = SCENARIOS[image.image_type]
        decoded = preprocessing.decode_image(image.data)
        height, width = decoded.shape[:2]
        gray = preprocessing.to_normalized_gray(decoded) if image.image_type is ImageType.THERMAL else None

        detections: list[Detection] = []
        for i in range(count):
            scenario = scenarios[(seed // 4 + i) % len(scenarios)]
            if gray is not None and i == 0:
                box = preprocessing.brightest_region(gray)
            else:
                box = None
            if box is None:
                box = preprocessing.grid_cell(width, height, (seed >> 8) + i * 5)
            detections.append(
                Detection(
                    defect_type=scenario.defect_type,
                    severity=scenario.severity,
                    title=scenario.title,
                    description=f"{scenario.description} [СИМУЛЯЦИЯ - не проверенный результат ИИ]",
                    recommendation=CATALOG[scenario.defect_type].recommendation,
                    confidence=None,
                    bounding_box=box,
                    extra={"scenario_index": (seed // 4 + i) % len(scenarios)},
                )
            )
        return detections
