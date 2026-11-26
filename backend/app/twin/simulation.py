"""Deterministic simulated ground truth for panels (docs/SIMULATION_SPEC.md §6).

These parameters only drive the synthetic rendering of the scene. They are never passed to the
AI model, which sees only rendered pixels.
"""

import random

DEFECT_WEIGHTS = (
    ("SOILING", 0.35),
    ("HOTSPOT", 0.30),
    ("PARTIAL_SHADING", 0.20),
    ("SURFACE_DAMAGE", 0.15),
)


def simulated_condition(seed: int, code: str, defect_rate: float) -> dict:
    rng = random.Random(f"{seed}:{code}")
    if rng.random() >= defect_rate:
        return {"defects": []}
    kinds, weights = zip(*DEFECT_WEIGHTS, strict=True)
    kind = rng.choices(kinds, weights=weights, k=1)[0]
    defect: dict = {"type": kind, "seed": rng.randrange(1, 2**31 - 1)}
    if kind == "SOILING":
        variant = rng.choice(["patch", "patch", "band"])
        defect.update(
            variant=variant,
            u=round(rng.uniform(0.3, 0.7), 3),
            v=round(rng.uniform(0.75, 0.9) if variant == "band" else rng.uniform(0.3, 0.7), 3),
            size=round(rng.uniform(0.15, 0.35), 3),
            intensity=round(rng.uniform(0.35, 0.75), 3),
        )
    elif kind == "HOTSPOT":
        defect.update(
            variant="cell",
            u=round(rng.uniform(0.2, 0.8), 3),
            v=round(rng.uniform(0.15, 0.85), 3),
            size=round(rng.uniform(0.03, 0.08), 3),
            intensity=round(rng.uniform(15, 35), 1),
        )
    elif kind == "PARTIAL_SHADING":
        defect.update(
            variant=rng.choice(["left", "right", "top", "bottom"]),
            u=0.5,
            v=0.5,
            size=round(rng.uniform(0.2, 0.5), 3),
            intensity=0.35,
        )
    else:  # SURFACE_DAMAGE
        defect.update(
            variant="impact",
            u=round(rng.uniform(0.25, 0.75), 3),
            v=round(rng.uniform(0.2, 0.8), 3),
            size=round(rng.uniform(0.10, 0.35), 3),
            intensity=1.0,
        )
    return {"defects": [defect]}
