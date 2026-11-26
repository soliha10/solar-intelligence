"""Reference catalogue of defect categories and the imaging modality they belong to.

Note: hidden cell damage such as microcracks cannot be reliably identified from
ordinary RGB or thermal imagery. Electroluminescence (EL) imaging or other
methods are required, so no such category is offered here.
"""

from dataclasses import dataclass

from app.models.enums import DefectType, ImageType

T = DefectType


@dataclass(frozen=True)
class DefectCategory:
    label: str
    modality: ImageType
    recommendation: str


CATALOG: dict[DefectType, DefectCategory] = {
    T.HOTSPOT: DefectCategory(
        "Hotspot",
        ImageType.THERMAL,
        "Verify on site with a handheld thermal camera and I-V curve trace; check bypass diodes "
        "and look for cell damage or local shading before deciding on module replacement.",
    ),
    T.UNEVEN_HEATING: DefectCategory(
        "Uneven heating",
        ImageType.THERMAL,
        "Compare string currents in SCADA/inverter logs and inspect connectors and junction boxes "
        "for the affected modules.",
    ),
    T.ABNORMAL_THERMAL_ZONE: DefectCategory(
        "Abnormal thermal zone",
        ImageType.THERMAL,
        "Schedule a close-range thermal re-inspection under stable irradiance (>600 W/m²) to "
        "confirm the anomaly.",
    ),
    T.VISIBLE_MECHANICAL_DAMAGE: DefectCategory(
        "Visible mechanical damage",
        ImageType.RGB,
        "Inspect the module glass and backsheet on site; isolate the string if the glass is "
        "broken to reduce safety and moisture-ingress risk.",
    ),
    T.SURFACE_CRACK: DefectCategory(
        "Surface crack (visible glass crack)",
        ImageType.RGB,
        "Confirm visually on site. Note: hidden cell microcracks require EL imaging and cannot "
        "be confirmed from RGB imagery.",
    ),
    T.SOILING: DefectCategory(
        "Soiling",
        ImageType.RGB,
        "Add the affected rows to the next cleaning cycle and compare yield before and after.",
    ),
    T.DUST_OR_SAND: DefectCategory(
        "Dust / sand accumulation",
        ImageType.RGB,
        "Schedule cleaning; consider increasing cleaning frequency during dry or windy seasons.",
    ),
    T.PARTIAL_SHADING: DefectCategory(
        "Partial shading",
        ImageType.RGB,
        "Identify the shading source (vegetation, structures, debris) and remove or trim it.",
    ),
    T.FRAME_OR_MOUNT_DAMAGE: DefectCategory(
        "Frame / mount damage",
        ImageType.RGB,
        "Inspect the mounting structure and clamps; re-torque or replace damaged components.",
    ),
    T.VISUAL_ANOMALY: DefectCategory(
        "Visual anomaly",
        ImageType.RGB,
        "Manual review by a diagnostic engineer is recommended.",
    ),
}


def modality_of(defect_type: DefectType) -> ImageType:
    return CATALOG[defect_type].modality
