"""Dataset rendered from the simulator scene: layout, labels, determinism, class balance."""

import filecmp
import json

import cv2
import yaml

from tests.conftest import TINY, render

NAMES = {"rgb": ["soiling", "bird_droppings", "partial_shading", "glass_crack"], "thermal": ["hotspot", "uneven_heating"]}
SPLIT = {("rgb", "train"): "rgb-train", ("rgb", "val"): "rgb-val", ("thermal", "train"): "thermal-train", ("thermal", "val"): "thermal-val"}


def test_layout_yaml_and_counts(tiny_dataset):
    for m in ("rgb", "thermal"):
        y = yaml.safe_load((tiny_dataset / m / "dataset.yaml").read_text())
        assert y["nc"] == len(NAMES[m]) and [y["names"][k] for k in sorted(y["names"])] == NAMES[m]
        for split in ("train", "val"):
            imgs = sorted((tiny_dataset / m / "images" / split).glob("*.jpg"))
            assert len(imgs) == TINY[SPLIT[(m, split)]]
            for p in imgs:
                assert (tiny_dataset / m / "labels" / split / f"{p.stem}.txt").is_file()
    cfg = json.loads((tiny_dataset / "generation_config.json").read_text())
    assert cfg["seed"] == 123 and cfg["image_size"] == 640 and cfg["classes"] == NAMES


def test_labels_are_valid_yolo_boxes(tiny_dataset):
    n = 0
    for m in ("rgb", "thermal"):
        for lab in (tiny_dataset / m / "labels").rglob("*.txt"):
            for line in filter(None, lab.read_text().split("\n")):
                c, x, y, w, h = line.split()
                assert 0 <= int(c) < len(NAMES[m])
                assert all(0 <= float(v) <= 1 for v in (x, y, w, h)) and float(w) > 0 and float(h) > 0
                n += 1
        img = cv2.imread(str(next((tiny_dataset / m / "images" / "train").glob("*.jpg"))))
        assert img.shape == (640, 640, 3)
    assert n > 0


def test_val_samples_are_not_in_train(tiny_dataset):
    rows = [json.loads(line) for line in (tiny_dataset / "samples.jsonl").read_text().splitlines()]
    assert {r["i"] for r in rows if r["split"] == "train"}.isdisjoint({r["i"] for r in rows if r["split"] == "val"})


def test_same_seed_renders_identical_samples(tiny_dataset, tmp_path):
    other = tmp_path / "again"
    render(other, 123, {"rgb-train": 3, "rgb-val": 0, "thermal-train": 2, "thermal-val": 0}, 5192)
    for m, n in (("rgb", 3), ("thermal", 2)):
        for i in range(n):
            stem = f"{m}_s{i:05d}"
            assert (tiny_dataset / m / "labels/train" / f"{stem}.txt").read_text() == (other / m / "labels/train" / f"{stem}.txt").read_text()
            assert filecmp.cmp(tiny_dataset / m / "images/train" / f"{stem}.jpg", other / m / "images/train" / f"{stem}.jpg", shallow=False)
