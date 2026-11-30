"""Render docs/AI_MODEL.md tables from models/*/model.json, metrics.json and twin_agreement.json.

    python -m evaluation.report   # prints markdown; numbers are copied verbatim from the JSON files
"""

import json

from common.paths import MODELS_DIR


def _load(path):
    return json.loads(path.read_text()) if path.is_file() else None


def training_table() -> str:
    rows = ["| Modality | Epochs | imgsz | Batch | Device | Training time | Weights | Trained at |", "|---|---|---|---|---|---|---|---|"]
    for m in ("rgb", "thermal"):
        c = _load(MODELS_DIR / m / "model.json")
        if c:
            rows.append(f"| {m} | {c['epochs_completed']}/{c['epochs']} | {c['imgsz']} | {c['batch']} | {c['device']} "
                        f"({c.get('cpu_threads', '?')} threads) | {c['training_seconds'] / 60:.1f} min | {c.get('weights', '')} | {c['trained_at'][:19]} |")
    return "\n".join(rows)


def metrics_tables() -> str:
    out = []
    for m in ("rgb", "thermal"):
        x = _load(MODELS_DIR / m / "metrics.json")
        if not x:
            out.append(f"**{m}**: not evaluated.")
            continue
        out.append(f"**{m.upper()}** - {x['model']} (version {x.get('model_version')}), {x['images']} val images, evaluated {x['evaluated_at'][:19]}")
        out.append("")
        out.append("| Class | Precision | Recall | mAP50 | mAP50-95 |\n|---|---|---|---|---|")
        out.append(f"| **all** | {x['precision']:.3f} | {x['recall']:.3f} | {x['map50']:.3f} | {x['map50_95']:.3f} |")
        for c in x["per_class"]:
            out.append(f"| {c['class_name']} | {c['precision']:.3f} | {c['recall']:.3f} | {c['map50']:.3f} | {c['map50_95']:.3f} |")
        cm = x["confusion_matrix"]
        out.append("")
        out.append("Confusion matrix (rows = predicted, columns = true):\n")
        out.append("| pred \\ true | " + " | ".join(cm["labels"]) + " |")
        out.append("|---" * (len(cm["labels"]) + 1) + "|")
        for label, row in zip(cm["labels"], cm["matrix"], strict=True):
            out.append(f"| {label} | " + " | ".join(str(v) for v in row) + " |")
        out.append("")
    return "\n".join(out)


def agreement_table() -> str:
    s = _load(MODELS_DIR / "twin_agreement.json")
    if not s:
        return "Not run (npm run test:e2e:ai)."
    rows = [f"{s['mission']} over rows {', '.join(s['rows'])} of {s['plant']}: {s['panels']} panels, "
            f"{s['panels_exact_match']} with exactly the ground-truth classes ({s['level']}).", "",
            "| Class | TP | FP | FN | Precision | Recall |", "|---|---|---|---|---|---|"]
    for c, r in s["per_class"].items():
        f = lambda v: "-" if v is None else f"{v:.2f}"  # noqa: E731
        rows.append(f"| {c} | {r['tp']} | {r['fp']} | {r['fn']} | {f(r['precision'])} | {f(r['recall'])} |")
    return "\n".join(rows)


if __name__ == "__main__":
    print(training_table(), "\n\n", metrics_tables(), "\n\n", agreement_table())
