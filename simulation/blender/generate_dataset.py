"""Blender (4.x) procedural synthetic dataset generator — high-fidelity alternative path.

Run headless (Blender must be installed; it is free and open source):

    blender -b -P simulation/blender/generate_dataset.py -- \
        --seed 42 --out data/synthetic_blender --count 200 --config simulation/configs/blender_default.json

Builds a procedural solar row (cells-grid material, aluminium frame, mounting rails, sand ground),
applies the defect types of docs/SIMULATION_SPEC.md with procedural materials, randomises camera
angle/distance, sun intensity, shadow position, panel orientation, dust intensity and defect
location/size, renders an RGB pass (Cycles or EEVEE) and a SIMULATED thermal pass (emission
shaders driven by the spec's temperature model through an inferno colour ramp), projects defect
extents to the camera and writes YOLO labels in the same layout as the NumPy/OpenCV generator:

    <out>/{rgb,thermal}/{images,labels}/{train,val}/, <out>/metadata/, dataset.yaml files

NOTE: the models shipped in ai-service/models were trained on the NumPy/OpenCV generator output,
not on this script's output (Blender was not available on the development machine).
"""

import argparse
import json
import math
import random
import sys
from pathlib import Path

# --- Pure-Python parts (importable without Blender, e.g. for compile checks/tests) ------------

RGB_CLASSES = ["soiling", "partial_shading", "surface_damage"]
THERMAL_CLASSES = ["hotspot"]
MODULE_W, MODULE_L, PITCH, TILT_DEG = 1.0, 1.7, 1.1, 25.0
T_MIN, T_MAX = 25.0, 75.0

# Inferno ramp control points (subset of the 256-entry LUT; Blender interpolates linearly).
INFERNO_STOPS = [
    (0.00, (0.0015, 0.0005, 0.0139)),
    (0.15, (0.1062, 0.0473, 0.2811)),
    (0.30, (0.3181, 0.0717, 0.4855)),
    (0.45, (0.5285, 0.1481, 0.4180)),
    (0.60, (0.7364, 0.2155, 0.3302)),
    (0.75, (0.9176, 0.3786, 0.1773)),
    (0.90, (0.9874, 0.6489, 0.0396)),
    (1.00, (0.9884, 0.9984, 0.6449)),
]


def parse_args(argv: list[str]) -> argparse.Namespace:
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--out", type=Path, default=Path("data/synthetic_blender"))
    p.add_argument("--count", type=int, default=200, help="images per modality (80/20 train/val)")
    p.add_argument("--config", type=Path, default=None)
    return p.parse_args(argv)


def load_config(path: Path | None) -> dict:
    cfg = {
        "resolution": 640,
        "engine": "BLENDER_EEVEE_NEXT",
        "samples": 32,
        "camera_distance": [2.6, 3.4],
        "camera_tilt_jitter_deg": 6.0,
        "fov_deg": 40.0,
        "sun_strength": [2.0, 6.0],
        "sun_elevation_deg": [25.0, 70.0],
        "sun_azimuth_deg": [0.0, 360.0],
        "normal_fraction": 0.22,
        "defect_weights": {"SOILING": 0.35, "PARTIAL_SHADING": 0.20, "SURFACE_DAMAGE": 0.15},
        "dust_alpha": [0.35, 0.75],
        "hotspot_intensity_c": [15.0, 35.0],
        "hotspot_sigma": [0.03, 0.08],
        "val_fraction": 0.2,
    }
    if path and path.is_file():
        cfg.update(json.loads(path.read_text()))
    return cfg


def temp_to_ramp(t: float) -> float:
    return min(1.0, max(0.0, (t - T_MIN) / (T_MAX - T_MIN)))


def sample_defect(rng: random.Random, modality: str, cfg: dict) -> dict:
    if modality == "thermal":
        return {"type": "HOTSPOT", "u": rng.uniform(0.12, 0.88), "v": rng.uniform(0.08, 0.92),
                "sigma": rng.uniform(*cfg["hotspot_sigma"]), "intensity": rng.uniform(*cfg["hotspot_intensity_c"])}
    w = cfg["defect_weights"]
    t = rng.choices(list(w), weights=list(w.values()))[0]
    if t == "SOILING":
        return {"type": t, "u": rng.uniform(0.25, 0.75), "v": rng.uniform(0.2, 0.8), "size": rng.uniform(0.15, 0.35),
                "alpha": rng.uniform(*cfg["dust_alpha"])}
    if t == "PARTIAL_SHADING":
        return {"type": t, "edge": rng.choice(["left", "right", "top", "bottom"]), "coverage": rng.uniform(0.2, 0.5)}
    return {"type": t, "u": rng.uniform(0.2, 0.8), "v": rng.uniform(0.15, 0.85), "size": rng.uniform(0.10, 0.35),
            "cracks": rng.randint(6, 12)}


def defect_uv_extent(d: dict) -> tuple[float, float, float, float]:
    """Approximate UV bounding box (u0, v0, u1, v1) of a defect on the panel surface."""
    if d["type"] == "SOILING":
        r = d["size"] * 0.9
        return (d["u"] - r, d["v"] - r / 1.7, d["u"] + r, d["v"] + r / 1.7)
    if d["type"] == "PARTIAL_SHADING":
        c = d["coverage"]
        return {"left": (0, 0, c, 1), "right": (1 - c, 0, 1, 1), "top": (0, 0, 1, c), "bottom": (0, 1 - c, 1, 1)}[d["edge"]]
    if d["type"] == "SURFACE_DAMAGE":
        r = d["size"] * 0.8
        return (d["u"] - r, d["v"] - r / 1.7, d["u"] + r, d["v"] + r / 1.7)
    r = 1.79 * d["sigma"]  # where the gaussian falls to 20 % of its peak
    return (d["u"] - r, d["v"] - r / 1.7, d["u"] + r, d["v"] + r / 1.7)


# --- Blender scene construction ------------------------------------------------------------------


def build_scene(cfg: dict):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = cfg["engine"]
    scene.render.resolution_x = scene.render.resolution_y = cfg["resolution"]
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 92
    if cfg["engine"] == "CYCLES":
        scene.cycles.samples = cfg["samples"]
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    scene.world = world
    return scene


def make_panel_material(name: str, defects: list[dict]):
    """Procedural cells grid + frame; defects mixed in via texture-coordinate masks."""
    import bpy

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.25
    coord = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(coord.outputs["UV"], sep.inputs[0])
    # Cells: brick texture gives a regular grid with mortar = cell gaps.
    brick = nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Color1"].default_value = (0.0105, 0.0236, 0.0666, 1)  # #1B2A4A (linear)
    brick.inputs["Color2"].default_value = (0.0105, 0.0236, 0.0666, 1)
    brick.inputs["Mortar"].default_value = (0.0273, 0.0545, 0.162, 1)  # #2E4270
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = 0.01
    brick.inputs["Brick Width"].default_value = 1 / 6
    brick.inputs["Row Height"].default_value = 1 / 10
    links.new(coord.outputs["UV"], brick.inputs["Vector"])
    color = brick.outputs["Color"]
    for i, d in enumerate(defects):
        mask = _uv_mask(nt, sep, d, f"m{i}")
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        links.new(mask, mix.inputs["Factor"])
        links.new(color, mix.inputs[6])
        if d["type"] == "SOILING":
            mix.inputs[7].default_value = (0.352, 0.235, 0.117, 1)  # #A08660
        elif d["type"] == "PARTIAL_SHADING":
            mix.inputs[7].default_value = (0.004, 0.008, 0.023, 1)
        else:  # SURFACE_DAMAGE: light shattered glass
            mix.inputs[7].default_value = (0.72, 0.77, 0.85, 1)
        color = mix.outputs[2]
    links.new(color, bsdf.inputs["Base Color"])
    return mat


def _uv_mask(nt, sep, d: dict, name: str):
    """Soft radial (or edge) mask in UV space as a node output."""
    nodes, links = nt.nodes, nt.links
    if d["type"] == "PARTIAL_SHADING":
        axis = 0 if d["edge"] in ("left", "right") else 1
        comp = sep.outputs[axis]
        ramp = nodes.new("ShaderNodeMapRange")
        c = d["coverage"]
        if d["edge"] in ("left", "bottom"):
            ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = c + 0.03, c - 0.03
        else:
            ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = 1 - c - 0.03, 1 - c + 0.03
        links.new(comp, ramp.inputs["Value"])
        return ramp.outputs["Result"]
    cx, cy = d["u"], 1 - d["v"]
    radius = d.get("size", d.get("sigma", 0.05)) * (0.9 if d["type"] != "HOTSPOT" else 1.79)
    vec = nodes.new("ShaderNodeCombineXYZ")
    vec.inputs[0].default_value, vec.inputs[1].default_value = cx, cy
    dist = nodes.new("ShaderNodeVectorMath")
    dist.operation = "DISTANCE"
    comb = nodes.new("ShaderNodeCombineXYZ")
    links.new(sep.outputs[0], comb.inputs[0])
    links.new(sep.outputs[1], comb.inputs[1])
    links.new(comb.outputs[0], dist.inputs[0])
    links.new(vec.outputs[0], dist.inputs[1])
    rng = nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value, rng.inputs["From Max"].default_value = radius, radius * 0.6
    links.new(dist.outputs["Value"], rng.inputs["Value"])
    return rng.outputs["Result"]


def make_thermal_material(name: str, base_c: float, defects: list[dict]):
    """Emission = inferno(temperature); hotspots add a gaussian-like radial term."""
    import bpy

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    for n in list(nodes):
        nodes.remove(n)
    out = nodes.new("ShaderNodeOutputMaterial")
    emit = nodes.new("ShaderNodeEmission")
    ramp = nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = INFERNO_STOPS[0][0], (*INFERNO_STOPS[0][1], 1)
    els[1].position, els[1].color = INFERNO_STOPS[-1][0], (*INFERNO_STOPS[-1][1], 1)
    for pos, col in INFERNO_STOPS[1:-1]:
        e = els.new(pos)
        e.color = (*col, 1)
    coord = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(coord.outputs["UV"], sep.inputs[0])
    value = nodes.new("ShaderNodeValue")
    value.outputs[0].default_value = temp_to_ramp(base_c)
    acc = value.outputs[0]
    for i, d in enumerate(defects):
        if d["type"] not in ("HOTSPOT", "PARTIAL_SHADING"):
            continue
        mask = _uv_mask(nt, sep, d, f"t{i}")
        mul = nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        delta = d.get("intensity", 0.0) if d["type"] == "HOTSPOT" else -4.0
        mul.inputs[1].default_value = delta / (T_MAX - T_MIN)
        links.new(mask, mul.inputs[0])
        add = nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        add.use_clamp = True
        links.new(acc, add.inputs[0])
        links.new(mul.outputs[0], add.inputs[1])
        acc = add.outputs[0]
    links.new(acc, ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], emit.inputs["Color"])
    links.new(emit.outputs[0], out.inputs[0])
    return mat


def flat_emission(name: str, temp_c: float):
    import bpy

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    for n in list(nodes):
        nodes.remove(n)
    out = nodes.new("ShaderNodeOutputMaterial")
    emit = nodes.new("ShaderNodeEmission")
    t = temp_to_ramp(temp_c)
    col = INFERNO_STOPS[0][1]
    for (p0, c0), (p1, c1) in zip(INFERNO_STOPS, INFERNO_STOPS[1:]):
        if p0 <= t <= p1:
            f = (t - p0) / (p1 - p0)
            col = tuple(a + (b - a) * f for a, b in zip(c0, c1))
    emit.inputs["Color"].default_value = (*col, 1)
    mat.node_tree.links.new(emit.outputs[0], out.inputs[0])
    return mat


def add_panel(name: str, x: float, mat):
    import bpy

    bpy.ops.mesh.primitive_plane_add(size=1, location=(x, 0, 1.2))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (MODULE_W, MODULE_L, 1)
    obj.rotation_euler = (math.radians(TILT_DEG), 0, 0)
    obj.data.materials.append(mat)
    return obj


def render_sample(cfg: dict, rng: random.Random, modality: str, out_img: Path) -> tuple[list[dict], list[str]]:
    import bpy
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector

    scene = build_scene(cfg)
    normal = rng.random() < cfg["normal_fraction"]
    defects = [] if normal else [sample_defect(rng, modality, cfg)]

    if modality == "rgb":
        ground_mat = bpy.data.materials.new("sand")
        ground_mat.diffuse_color = (0.485, 0.362, 0.195, 1)  # #B9A27A
        panel_mat = make_panel_material("panel", defects)
        neighbour_mat = make_panel_material("neighbour", [])
        sun = bpy.data.lights.new("sun", "SUN")
        sun.energy = rng.uniform(*cfg["sun_strength"])
        sun_obj = bpy.data.objects.new("sun", sun)
        el, az = math.radians(rng.uniform(*cfg["sun_elevation_deg"])), math.radians(rng.uniform(*cfg["sun_azimuth_deg"]))
        sun_obj.rotation_euler = (math.pi / 2 - el, 0, az)  # shadow position varies with the sun
        scene.collection.objects.link(sun_obj)
    else:
        ground_mat = flat_emission("ground_t", 30.0)
        panel_mat = make_thermal_material("panel_t", 38.0 + rng.uniform(-1, 1), defects)
        neighbour_mat = make_thermal_material("neighbour_t", 38.0 + rng.uniform(-1, 1), [])

    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(ground_mat)
    centre = add_panel("panel_center", 0.0, panel_mat)
    add_panel("panel_left", -PITCH, neighbour_mat)
    add_panel("panel_right", PITCH, neighbour_mat)
    centre.rotation_euler.z = math.radians(rng.uniform(-4, 4))  # panel orientation jitter

    # Camera along the panel normal at the capture distance, with jitter (spec §3).
    tilt = math.radians(TILT_DEG)
    n = Vector((0, -math.sin(tilt), math.cos(tilt)))
    dist = rng.uniform(*cfg["camera_distance"])
    jitter = math.radians(cfg["camera_tilt_jitter_deg"])
    offset = Vector((rng.uniform(-1, 1) * math.tan(jitter), rng.uniform(-1, 1) * math.tan(jitter), 0)) * dist
    cam_data = bpy.data.cameras.new("cam")
    cam_data.angle = math.radians(cfg["fov_deg"])
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = Vector((0, 0, 1.2)) + n * dist + offset
    direction = Vector((0, 0, 1.2)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = str(out_img)
    bpy.ops.render.render(write_still=True)

    labels = []
    cls_of = {"SOILING": 0, "PARTIAL_SHADING": 1, "SURFACE_DAMAGE": 2, "HOTSPOT": 0}
    mw = centre.matrix_world
    for d in defects:
        u0, v0, u1, v1 = defect_uv_extent(d)
        corners = [mw @ Vector((u - 0.5, 0.5 - v, 0)) for u in (max(0, u0), min(1, u1)) for v in (max(0, v0), min(1, v1))]
        pts = [world_to_camera_view(scene, cam, c) for c in corners]
        xs = [min(max(p.x, 0), 1) for p in pts]
        ys = [min(max(1 - p.y, 0), 1) for p in pts]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        if x1 - x0 > 0.005 and y1 - y0 > 0.005:
            labels.append(f"{cls_of[d['type']]} {(x0 + x1) / 2:.6f} {(y0 + y1) / 2:.6f} {x1 - x0:.6f} {y1 - y0:.6f}")
    return defects, labels


def main() -> None:
    args = parse_args(sys.argv)
    cfg = load_config(args.config)
    out: Path = args.out
    for modality, classes in (("rgb", RGB_CLASSES), ("thermal", THERMAL_CLASSES)):
        n_val = int(args.count * cfg["val_fraction"])
        for i in range(args.count):
            split = "val" if i < n_val else "train"
            rng = random.Random(f"{args.seed}-{modality}-{i}")
            stem = f"{modality}_{split}_{i:05d}"
            img_dir, lbl_dir, meta_dir = (out / modality / "images" / split, out / modality / "labels" / split,
                                          out / "metadata" / modality / split)
            for d in (img_dir, lbl_dir, meta_dir):
                d.mkdir(parents=True, exist_ok=True)
            defects, labels = render_sample(cfg, rng, modality, img_dir / f"{stem}.jpg")
            (lbl_dir / f"{stem}.txt").write_text("".join(ln + "\n" for ln in labels))
            (meta_dir / f"{stem}.json").write_text(json.dumps({"synthetic": True, "generator": "blender",
                                                               "seed": f"{args.seed}-{modality}-{i}", "defects": defects}))
        (out / modality / "dataset.yaml").write_text(
            f"path: {(out / modality).resolve()}\ntrain: images/train\nval: images/val\nnc: {len(classes)}\n"
            "names:\n" + "".join(f"  {k}: {v}\n" for k, v in enumerate(classes))
        )
    (out / "generation_config.json").write_text(json.dumps({"seed": args.seed, "count": args.count, "config": cfg,
                                                            "generator": "blender"}, indent=2))


if __name__ == "__main__":
    main()
