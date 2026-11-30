"""Generate clearly-labelled SYNTHETIC sample images for demos and tests.

No real drone imagery is shipped with this project. These images are drawn
programmatically (panel grid + simple artefacts) and stamped
"SYNTHETIC SAMPLE" so they can never be mistaken for real inspection data.

Usage:
    python -m scripts.generate_samples [output_dir]
"""

import sys
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import ExifTags, Image, ImageDraw

DEFAULT_OUT = Path(__file__).resolve().parents[3] / "samples"
W, H = 1280, 960
ROWS, COLS = 4, 6


@dataclass(frozen=True)
class SampleSpec:
    name: str
    kind: str  # "rgb" | "thermal"
    variant: int
    gps: tuple[float, float] | None


def _panel_rects():
    margin, gap = 60, 18
    pw = (W - 2 * margin - (COLS - 1) * gap) // COLS
    ph = (H - 2 * margin - (ROWS - 1) * gap) // ROWS
    for r in range(ROWS):
        for c in range(COLS):
            x, y = margin + c * (pw + gap), margin + r * (ph + gap)
            yield r, c, (x, y, x + pw, y + ph)


def _stamp(draw: ImageDraw.ImageDraw, fill) -> None:
    draw.rectangle([0, H - 34, W, H], fill=(0, 0, 0))
    draw.text((14, H - 26), "SYNTHETIC SAMPLE - generated for demonstration - NOT real drone imagery", fill=fill)


def render_rgb(variant: int) -> Image.Image:
    rng = np.random.default_rng(variant)
    ground = rng.normal(150, 12, (H, W, 3)).clip(0, 255).astype(np.uint8)
    ground[..., 0] = (ground[..., 0] * 0.95).astype(np.uint8)
    ground[..., 2] = (ground[..., 2] * 0.75).astype(np.uint8)
    img = Image.fromarray(ground, "RGB")
    d = ImageDraw.Draw(img)
    for _, _, rect in _panel_rects():
        d.rectangle(rect, fill=(28, 44, 82), outline=(190, 195, 205), width=4)
        x0, y0, x1, y1 = rect
        for k in range(1, 6):
            xx = x0 + (x1 - x0) * k // 6
            d.line([xx, y0, xx, y1], fill=(48, 66, 108), width=1)
    rects = [r for *_, r in _panel_rects()]
    target = rects[(variant * 7) % len(rects)]
    x0, y0, x1, y1 = target
    if variant % 3 == 0:  # dust patch
        d.ellipse([x0 + 10, y0 + 10, x1 - 20, y1 - 10], fill=(168, 142, 104))
    elif variant % 3 == 1:  # shadow band
        d.polygon([(x0, y0), (x1, y0 + 40), (x1, y1), (x0 + 30, y1)], fill=(14, 20, 36))
    else:  # crack lines on glass
        d.line([x0 + 15, y0 + 20, x1 - 25, y1 - 15], fill=(220, 225, 235), width=3)
        d.line([x0 + 60, y0 + 15, x0 + 30, y1 - 20], fill=(220, 225, 235), width=2)
    _stamp(d, (255, 210, 60))
    return img


def render_thermal(variant: int) -> Image.Image:
    rng = np.random.default_rng(100 + variant)
    field = rng.normal(70, 6, (H, W)).astype(np.float32)
    for _, _, (x0, y0, x1, y1) in _panel_rects():
        field[y0:y1, x0:x1] = 115 + rng.normal(0, 3, (y1 - y0, x1 - x0))
    rects = [r for *_, r in _panel_rects()]
    x0, y0, x1, y1 = rects[(variant * 5 + 3) % len(rects)]
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    yy, xx = np.mgrid[0:H, 0:W]
    spread = 22 + 6 * (variant % 3)
    field += 120 * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * spread**2))
    if variant % 2:
        gx0, gy0, gx1, gy1 = rects[(variant * 3) % len(rects)]
        field[gy0:gy1, gx0:gx1] += np.linspace(0, 35, gx1 - gx0)[None, :]
    gray = cv2.normalize(field, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    colored = cv2.applyColorMap(gray, cv2.COLORMAP_INFERNO)
    img = Image.fromarray(cv2.cvtColor(colored, cv2.COLOR_BGR2RGB), "RGB")
    _stamp(ImageDraw.Draw(img), (120, 220, 255))
    return img


def _dms(value: float) -> tuple[float, float, float]:
    value = abs(value)
    deg = int(value)
    minutes_f = (value - deg) * 60
    minutes = int(minutes_f)
    return (float(deg), float(minutes), round((minutes_f - minutes) * 60, 4))


def exif_for(gps: tuple[float, float] | None, variant: int) -> Image.Exif:
    exif = Image.Exif()
    exif[ExifTags.Base.ImageDescription] = "SYNTHETIC SAMPLE - not real drone imagery"
    exif[ExifTags.Base.Software] = "solar-intelligence generate_samples"
    exif[ExifTags.Base.DateTime] = f"2026:{(variant % 9) + 1:02d}:15 10:{variant % 60:02d}:00"
    if gps:
        lat, lon = gps
        exif[ExifTags.IFD.GPSInfo] = {
            1: "N" if lat >= 0 else "S",
            2: _dms(lat),
            3: "E" if lon >= 0 else "W",
            4: _dms(lon),
        }
    return exif


def render(spec: SampleSpec) -> Image.Image:
    return render_rgb(spec.variant) if spec.kind == "rgb" else render_thermal(spec.variant)


def save(spec: SampleSpec, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / spec.name
    render(spec).save(path, format="JPEG", quality=88, exif=exif_for(spec.gps, spec.variant))
    return path


# Coordinates fall inside the boundary of seeded "Demo Site A" (fictional).
DEFAULT_SPECS = [
    SampleSpec("demo_site_a_rgb_01.jpg", "rgb", 1, (40.10120, 65.37050)),
    SampleSpec("demo_site_a_rgb_02.jpg", "rgb", 2, (40.10210, 65.37210)),
    SampleSpec("demo_site_a_rgb_03.jpg", "rgb", 3, (40.10060, 65.37330)),
    SampleSpec("demo_site_a_thermal_01.jpg", "thermal", 1, (40.10150, 65.37120)),
    SampleSpec("demo_site_a_thermal_02.jpg", "thermal", 2, (40.10240, 65.37280)),
    SampleSpec("demo_site_a_thermal_03.jpg", "thermal", 3, (40.10090, 65.36980)),
    SampleSpec("no_gps_rgb_01.jpg", "rgb", 4, None),
    SampleSpec("no_gps_thermal_01.jpg", "thermal", 4, None),
]


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    for spec in DEFAULT_SPECS:
        print(save(spec, out))


if __name__ == "__main__":
    main()
