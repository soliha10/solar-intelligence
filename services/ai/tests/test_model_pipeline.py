import json

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from common.thermal import temperature_to_bgr
from evaluation.evaluate import evaluate
from inference.app import create_app
from inference.service import ModelRegistry, thermal_to_celsius


def test_training_startup_produces_weights_and_card(tiny_models):
    for m in ("rgb", "thermal"):
        assert (tiny_models / m / "best.pt").stat().st_size > 100_000
        card = json.loads((tiny_models / m / "model.json").read_text())
        assert card["modality"] == m and card["synthetic"] is True and card["imgsz"] == 64
        assert "AGPL" in card["license"]


def test_evaluation_writes_metrics(tiny_dataset, tiny_models):
    metrics = evaluate("rgb", data_dir=tiny_dataset, models_dir=tiny_models, device="cpu", batch=4)
    on_disk = json.loads((tiny_models / "rgb" / "metrics.json").read_text())
    for key in ("precision", "recall", "map50", "map50_95", "per_class", "confusion_matrix", "images", "evaluated_at"):
        assert key in on_disk
    assert on_disk["synthetic_only"] is True
    cm = metrics["confusion_matrix"]
    assert cm["labels"] == ["soiling", "bird_droppings", "partial_shading", "glass_crack", "background"]
    assert len(cm["matrix"]) == 5 and all(len(r) == 5 for r in cm["matrix"])
    assert 0.0 <= metrics["map50"] <= 1.0


@pytest.fixture
def client(tiny_models):
    return TestClient(create_app(ModelRegistry(tiny_models, device="cpu")))


def _jpeg(modality: str, tiny_dataset) -> bytes:
    p = next((tiny_dataset / modality / "images" / "val").glob("*.jpg"))
    return p.read_bytes()


def test_detect_output_format(client, tiny_dataset):
    for modality in ("rgb", "thermal"):
        r = client.post("/detect", data={"modality": modality, "conf": "0.01"},
                        files={"file": ("x.jpg", _jpeg(modality, tiny_dataset), "image/jpeg")})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["modality"] == modality and body["image_size"] == [640, 640]
        assert isinstance(body["inference_ms"], float) and body["synthetic_model"] is True
        for d in body["detections"]:
            assert set(d) == {"class_name", "class_id", "confidence", "bbox", "measurements"}
            assert len(d["bbox"]) == 4 and 0 <= d["confidence"] <= 1
            if modality == "thermal":
                assert d["measurements"]["max_temp_c"] is not None


def test_detect_validation_and_health(client, tmp_path):
    assert client.post("/detect", data={"modality": "rgb"}, files={"file": ("a.txt", b"hello", "text/plain")}).status_code == 422
    assert client.post("/detect", data={"modality": "lidar"}, files={"file": ("a.jpg", b"\xff\xd8\xff", "image/jpeg")}).status_code == 422
    health = client.get("/health").json()
    assert health["models"]["rgb"]["available"] is True
    assert {m["modality"] for m in client.get("/models").json()} == {"rgb", "thermal"}


def test_missing_weights_return_503(tmp_path):
    c = TestClient(create_app(ModelRegistry(tmp_path, device="cpu")))
    ok, buf = cv2.imencode(".jpg", np.zeros((32, 32, 3), np.uint8))
    r = c.post("/detect", data={"modality": "rgb"}, files={"file": ("a.jpg", buf.tobytes(), "image/jpeg")})
    assert r.status_code == 503 and "train" in r.json()["detail"]
    assert c.get("/metrics").status_code == 404


def test_inverse_colormap_recovers_temperature():
    temps = np.linspace(26, 74, 48, dtype=np.float32).reshape(6, 8)
    recovered = thermal_to_celsius(temperature_to_bgr(temps))
    assert np.abs(recovered - temps).max() < 0.8
