"""AI inference service (independent from the platform backend).

    cd ai-service && .venv/bin/uvicorn inference.app:app --port 8100
"""

import logging
import os
from enum import StrEnum
from typing import Annotated

os.environ.setdefault("YOLO_VERBOSE", "False")  # quiet per-request logs

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

from inference.service import MAX_BYTES, MODALITIES, InvalidImageError, ModelRegistry, ModelUnavailableError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("ai-service")


class Modality(StrEnum):
    rgb = "rgb"
    thermal = "thermal"


def create_app(registry: ModelRegistry | None = None) -> FastAPI:
    app = FastAPI(
        title="Solar Intelligence AI Service",
        version="1.0.0",
        description="YOLO defect detection. Models are trained on SYNTHETIC data only and require "
        "real-world validation before operational use.",
    )
    reg = registry or ModelRegistry()
    app.state.registry = reg

    @app.get("/health")
    def health() -> dict:
        return {
            "status": "ok",
            "models": {
                m: {"available": reg.weights_path(m).is_file(), "loaded": reg.is_loaded(m), "path": str(reg.weights_path(m))}
                for m in MODALITIES
            },
        }

    @app.get("/models")
    def models() -> list[dict]:
        out = []
        for m in MODALITIES:
            info = reg.info(m)
            if info is None and not reg.weights_path(m).is_file():
                continue
            info = info or {}
            out.append({
                "name": info.get("name", f"{m}-model"),
                "modality": m,
                "version": info.get("version", "unknown"),
                "classes": info.get("classes", []),
                "imgsz": info.get("imgsz", 416),
                "trained_at": info.get("trained_at"),
                "dataset": info.get("dataset"),
                "epochs": info.get("epochs"),
                "device": info.get("device"),
                "synthetic": info.get("synthetic", True),
                "license": info.get("license"),
                "weights_path": str(reg.weights_path(m)),
                "available": reg.weights_path(m).is_file(),
                "loaded": reg.is_loaded(m),
            })
        return out

    @app.get("/metrics")
    def metrics() -> dict:
        data = {m: reg.metrics(m) for m in MODALITIES}
        if not any(data.values()):
            raise HTTPException(404, "No evaluation results yet. Run `python -m evaluation.evaluate --modality rgb|thermal`.")
        return data

    @app.post("/detect")
    async def detect(
        file: Annotated[UploadFile, File()],
        modality: Annotated[Modality, Form()],
        conf: Annotated[float, Form(ge=0.01, le=0.99)] = 0.35,
    ) -> dict:
        data = await file.read(MAX_BYTES + 1)
        try:
            return await run_in_threadpool(reg.detect, data, modality.value, conf)
        except InvalidImageError as e:
            raise HTTPException(422, str(e)) from None
        except ModelUnavailableError as e:
            raise HTTPException(503, str(e)) from None

    return app


app = create_app()
