"""Diagnostics provider interface.

Business logic (``app.services.diagnostics``) depends only on this module. Any
future computer-vision implementation (YOLO detector, segmentation model,
thermal anomaly analyser, ...) implements :class:`DiagnosticsProvider` and is
selected through ``DIAGNOSTICS_PROVIDER`` without changes to API routes or the
database layer.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field

from app.models.enums import DefectSeverity, DefectType, ImageType


@dataclass(frozen=True)
class ImageInput:
    image_id: int
    image_type: ImageType
    data: bytes
    sha256: str
    width: int | None = None
    height: int | None = None


@dataclass(frozen=True)
class Detection:
    defect_type: DefectType
    severity: DefectSeverity
    title: str
    description: str
    recommendation: str
    # Real models must report calibrated scores in [0, 1]. Simulated providers
    # must return None rather than inventing a number.
    confidence: float | None = None
    # Pixel coordinates inside the source image.
    bounding_box: dict[str, int] | None = None
    extra: dict[str, object] = field(default_factory=dict)


class ProviderUnavailableError(RuntimeError):
    """Raised when a provider cannot run (e.g. model weights missing)."""


class DiagnosticsProvider(ABC):
    #: Stable identifier stored with every diagnostic run.
    name: str
    version: str
    #: True when results are not produced by a validated model.
    is_simulated: bool
    supported_image_types: frozenset[ImageType]

    @abstractmethod
    def analyze(self, image: ImageInput) -> list[Detection]:
        """Analyse one image and return zero or more detections."""

    def disclaimer(self) -> str | None:
        return None
