"""Import Ultralytics in offline / no-telemetry mode. Import this before ``ultralytics``."""

import os

os.environ.setdefault("YOLO_OFFLINE", "1")  # no network checks or downloads

from ultralytics import YOLO, settings  # noqa: E402

settings.update({"sync": False})  # disable anonymous usage analytics


def set_cpu_threads(n: int | None = None) -> int:
    import torch

    n = n or int(os.environ.get("AI_TORCH_THREADS", min(6, os.cpu_count() or 1)))
    torch.set_num_threads(n)
    return n


def pick_device(requested: str = "auto") -> str:
    """auto → mps if usable, else cuda, else cpu. Override with AI_TRAIN_DEVICE."""
    requested = os.environ.get("AI_TRAIN_DEVICE", requested)
    if requested != "auto":
        return requested
    import torch

    if torch.backends.mps.is_available():
        try:
            torch.ones(2, device="mps").sum().item()
            return "mps"
        except Exception:  # noqa: BLE001
            pass
    if torch.cuda.is_available():
        return "0"
    return "cpu"


__all__ = ["YOLO", "pick_device"]
