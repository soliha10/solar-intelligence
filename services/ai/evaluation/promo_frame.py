"""Run the trained models on the promo video's drone-camera frame (B shot, 8.55 s) and write the real
model output into solar-promo/scene-data.json (so the video's "уверенность" is a model output).

    cd services/ai
    .venv/bin/python -m evaluation.promo_frame --frames ../../../solar-promo/model --scene ../../../solar-promo/scene-data.json

The frame (solar-promo/model_frame.mjs) shows whole rows from far away, while the models were trained
on the simulator's close-up captures. Run on the full frame, they detect nothing. As a drone pipeline
does, the target module is therefore cut out of the frame at the training scale. The crop is a square
in which the module spans the same share of the width as a panel in a median training capture:
1 m panel at 3.3 m, 40 deg FOV, so a share of 0.416. The crop is resized to 640 px and passed to
/detect. The rule is fixed in advance (not tuned per result), and both the full-frame result and the
crop result are stored in scene-data.json -> model_run. If nothing matches, the placeholder is kept
and the file says so.
"""

import argparse
import json
import math
from datetime import UTC, datetime
from pathlib import Path

import cv2

from common.paths import MODELS_DIR
from inference.service import ModelRegistry

MIN_CONF = 0.05  # report anything the model outputs above this; the platform threshold is 0.35
TRAIN_SHARE = 1.0 / (2 * 3.3 * math.tan(math.radians(20)))  # panel width / frame width in a median capture
OUT_PX = 640


def _overlap(a: list[float], b: list[float]) -> bool:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    return ix * iy > 0


def _detect_crop(reg: ModelRegistry, img, modality: str, centre: tuple[float, float], module_w: float) -> dict:
    side = module_w / TRAIN_SHARE
    x0 = int(round(max(0.0, min(img.shape[1] - side, centre[0] - side / 2))))
    y0 = int(round(max(0.0, min(img.shape[0] - side, centre[1] - side / 2))))
    s = int(round(side))
    crop = cv2.resize(img[y0 : y0 + s, x0 : x0 + s], (OUT_PX, OUT_PX), interpolation=cv2.INTER_CUBIC)
    ok, buf = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 92])
    res = reg.detect(buf.tobytes(), modality, conf=MIN_CONF)
    k = s / OUT_PX  # crop px -> frame px
    for d in res["detections"]:
        b = d["bbox"]
        d["bbox_frame"] = [round(x0 + b[0] * k, 1), round(y0 + b[1] * k, 1), round(x0 + b[2] * k, 1), round(y0 + b[3] * k, 1)]
    return {"crop_px": [x0, y0, s, s], "detections": res["detections"], "model": res["model"]}


def _best(dets: list[dict], cls: str, rect: list[float]) -> dict | None:
    hits = [d for d in dets if d["class_name"] == cls and _overlap(d["bbox_frame"], rect)]
    return max(hits, key=lambda d: d["confidence"], default=None)


def run(frames: Path, scene: Path, models_dir: Path = MODELS_DIR) -> dict:
    meta = json.loads((frames / "frame_8.55.json").read_text())
    reg = ModelRegistry(models_dir, device="cpu")
    ir = cv2.imread(str(frames / "frame_8.55_ir.jpg"))
    rgb = cv2.imread(str(frames / "frame_8.55_rgb.jpg"))
    full = {m: reg.detect((frames / f"frame_8.55_{n}.jpg").read_bytes(), m, conf=MIN_CONF)["detections"] for m, n in (("thermal", "ir"), ("rgb", "rgb"))}

    hx0, hy0, hx1, hy1 = meta["hot_rect_px"]
    pad = meta.get("hot_rect_pad_px", 0)
    module = [hx0 + pad, hy0 + pad, hx1 - pad, hy1 - pad]
    hot = _detect_crop(reg, ir, "thermal", ((hx0 + hx1) / 2, (hy0 + hy1) / 2), module[2] - module[0])
    dx0, dy0, dx1, dy1 = meta["dust_rect_px"]
    dust = _detect_crop(reg, rgb, "rgb", ((dx0 + dx1) / 2, (dy0 + dy1) / 2), (dx1 - dx0) / meta.get("dust_modules", 1))

    data = json.loads(scene.read_text())
    results = {}
    for defect_id, crop, cls, rect in (("B-14", hot, "hotspot", module), ("B-12", dust, "soiling", meta["dust_rect_px"])):
        entry = next(d for d in data["defects"] if d["id"] == defect_id)
        best = _best(crop["detections"], cls, rect)
        if best is not None:
            entry.update(confidence=round(best["confidence"], 2), confidence_source="model", bbox_px_960=best["bbox_frame"])
            entry.pop("model_note", None)
        else:
            entry["confidence_source"] = "placeholder"
            entry["model_note"] = f"YOLO26 не обнаружила {defect_id} на кадре 8,55 с"
        results[defect_id] = {k: entry.get(k) for k in ("confidence", "confidence_source", "model_note")}

    data["model_run"] = {
        "frame": "B shot, 8.55 s (solar-promo/model/frame_8.55_{ir,rgb}.jpg, 960x540)",
        "models": {"thermal": hot["model"], "rgb": dust["model"]},
        "method": f"module crop at training scale (module = {TRAIN_SHARE:.3f} of crop width) -> {OUT_PX} px -> /detect",
        "min_conf": MIN_CONF,
        "evaluated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "full_frame_detections": full,
        "crops": {"B-14": hot, "B-12": dust},
        "note": "Synthetic models on a synthetic scene; 'уверенность' is the model output, not validated accuracy.",
    }
    data["_comment"] = (
        "All numbers shown on screen come from this file. Temperatures and areas are SIMULATED values of the scene's "
        "own thermal/visual model. 'confidence' with confidence_source=model is the YOLO26 output on the 8.55 s frame "
        "(services/ai/evaluation/promo_frame.py, see model_run); 'placeholder' means the model did not produce it."
    )
    scene.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    return {"results": results, "full_frame_detections": {k: len(v) for k, v in full.items()},
            "crop_detections": {"B-14": [(d["class_name"], d["confidence"]) for d in hot["detections"]],
                                "B-12": [(d["class_name"], d["confidence"]) for d in dust["detections"]]}}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--frames", type=Path, required=True)
    p.add_argument("--scene", type=Path, required=True)
    a = p.parse_args()
    print(json.dumps(run(a.frames, a.scene), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
