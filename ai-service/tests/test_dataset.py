import filecmp
import json

import cv2
import yaml

from dataset_generator.common import IMG_SIZE
from dataset_generator.generate import generate
from tests.conftest import TINY

NC = {"rgb": 3, "thermal": 1}


def test_layout_and_yaml(tiny_dataset):
    for m in ("rgb", "thermal"):
        for kind in ("images", "labels"):
            for split in ("train", "val"):
                assert (tiny_dataset / m / kind / split).is_dir()
        y = yaml.safe_load((tiny_dataset / m / "dataset.yaml").read_text())
        assert y["nc"] == NC[m] and len(y["names"]) == NC[m]
    top = yaml.safe_load((tiny_dataset / "dataset.yaml").read_text())
    assert set(top["modalities"]) == {"rgb", "thermal"}
    cfg = json.loads((tiny_dataset / "generation_config.json").read_text())
    assert cfg["seed"] == 123 and cfg["counts"] == TINY


def test_same_seed_is_identical(tiny_dataset, tmp_path):
    other = tmp_path / "again"
    generate(other, seed=123, counts={"rgb": {"train": 4, "val": 0}, "thermal": {"train": 3, "val": 0}})
    for m, n in (("rgb", 4), ("thermal", 3)):
        for i in range(n):
            stem = f"{m}_train_{i:05d}"
            assert filecmp.cmp(tiny_dataset / m / "images/train" / f"{stem}.jpg", other / m / "images/train" / f"{stem}.jpg", shallow=False)
            assert (tiny_dataset / m / "labels/train" / f"{stem}.txt").read_text() == (other / m / "labels/train" / f"{stem}.txt").read_text()


def test_different_seed_differs(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    counts = {"rgb": {"train": 2, "val": 0}, "thermal": {"train": 0, "val": 0}}
    generate(a, 1, counts)
    generate(b, 2, counts)
    assert not filecmp.cmp(a / "rgb/images/train/rgb_train_00000.jpg", b / "rgb/images/train/rgb_train_00000.jpg", shallow=False)


def test_annotations_are_valid_and_match_metadata(tiny_dataset):
    for m in ("rgb", "thermal"):
        for split in ("train", "val"):
            for lbl in (tiny_dataset / m / "labels" / split).glob("*.txt"):
                img = cv2.imread(str(tiny_dataset / m / "images" / split / f"{lbl.stem}.jpg"))
                assert img.shape[:2] == (IMG_SIZE, IMG_SIZE)
                meta = json.loads((tiny_dataset / "metadata" / m / split / f"{lbl.stem}.json").read_text())
                assert meta["synthetic"] is True
                lines = [ln.split() for ln in lbl.read_text().splitlines() if ln.strip()]
                assert len(lines) == len(meta["labels"])
                if meta["params"]["normal"]:
                    # normal images have no defect on the centre panel
                    assert all(d["panel"] != "center" or d["type"] in ("PARTIAL_SHADING", "SOILING") and m == "thermal"
                               for d in meta["defects"])
                for parts, lab in zip(lines, meta["labels"], strict=True):
                    cls, cx, cy, w, h = int(parts[0]), *map(float, parts[1:])
                    assert 0 <= cls < NC[m] and cls == lab["class_id"]
                    assert 0 < w <= 1 and 0 < h <= 1 and 0 <= cx - w / 2 + 1e-6 and cx + w / 2 <= 1 + 1e-6
                    x0, y0, x1, y1 = lab["bbox_px"]
                    assert abs((x0 + x1) / 2 / IMG_SIZE - cx) < 1e-4 and abs((x1 - x0) / IMG_SIZE - w) < 1e-4
                    defect = meta["defects"][lab["defect_index"]]
                    expected = {"rgb": {0: "SOILING", 1: "PARTIAL_SHADING", 2: "SURFACE_DAMAGE"}, "thermal": {0: "HOTSPOT"}}[m][cls]
                    assert defect["type"] == expected


def test_thermal_distractors_are_unlabelled(tmp_path):
    generate(tmp_path, 5, {"rgb": {"train": 0, "val": 0}, "thermal": {"train": 30, "val": 0}})
    seen = 0
    for meta_path in (tmp_path / "metadata/thermal/train").glob("*.json"):
        meta = json.loads(meta_path.read_text())
        labelled = {lab["defect_index"] for lab in meta["labels"]}
        for i, d in enumerate(meta["defects"]):
            if d["type"] != "HOTSPOT":
                seen += 1
                assert i not in labelled
    assert seen > 0
