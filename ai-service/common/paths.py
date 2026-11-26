from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = AI_ROOT.parent
DATA_DIR = PROJECT_ROOT / "data" / "synthetic"
MODELS_DIR = AI_ROOT / "models"
RUNS_DIR = AI_ROOT / "runs"

CLASSES = {"rgb": ["soiling", "partial_shading", "surface_damage"], "thermal": ["hotspot"]}


def dataset_yaml(modality: str, data_dir: Path = DATA_DIR) -> Path:
    return data_dir / modality / "dataset.yaml"


def model_dir(modality: str, models_dir: Path = MODELS_DIR) -> Path:
    return models_dir / modality
