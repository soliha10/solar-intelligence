"""Extension point for a real, trained computer-vision model.

NOT IMPLEMENTED IN THE MVP — no dataset or trained weights exist yet. This
class documents where a future model plugs in. See docs/AI_DIAGNOSTICS.md for
dataset, annotation and evaluation requirements.

Typical integration (e.g. a YOLO detector exported to TorchScript/ONNX):

1. ``load()``  – load weights from ``DIAGNOSTICS_MODEL_PATH`` once (lazy).
2. ``preprocess`` – decode with ``preprocessing.decode_image``, resize/letterbox,
   normalise; for radiometric thermal data convert to temperature arrays.
3. ``infer``   – run the model; obtain boxes, class ids, scores.
4. ``postprocess`` – NMS, score threshold, map class ids → ``DefectType``,
   map scores → severity using validated thresholds.
5. Return ``Detection`` objects with calibrated ``confidence`` values and set
   ``is_simulated = False`` so records are stored as ``AI_MODEL``.
"""

from pathlib import Path

from app.diagnostics.base import Detection, DiagnosticsProvider, ImageInput, ProviderUnavailableError
from app.models.enums import ImageType


class FutureModelDiagnosticsProvider(DiagnosticsProvider):
    name = "model"
    version = "0.0.0"
    is_simulated = False
    supported_image_types = frozenset({ImageType.RGB, ImageType.THERMAL})

    def __init__(self, model_path: str | None) -> None:
        self.model_path = Path(model_path) if model_path else None
        self._model: object | None = None

    def load(self) -> None:
        if self.model_path is None or not self.model_path.is_file():
            raise ProviderUnavailableError(
                "No trained model is available. Set DIAGNOSTICS_MODEL_PATH to validated model "
                "weights, or use DIAGNOSTICS_PROVIDER=demo."
            )
        # Example (requires `torch` to be installed):
        #   import torch
        #   self._model = torch.jit.load(str(self.model_path)).eval()
        raise ProviderUnavailableError("Model loading is not implemented in this MVP.")

    def analyze(self, image: ImageInput) -> list[Detection]:
        if self._model is None:
            self.load()
        raise ProviderUnavailableError("Model inference is not implemented in this MVP.")
