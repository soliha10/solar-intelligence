"""Test double of services/ai for the E2E run (no trained model needed).

It is NOT a model: it returns one fixed thermal "hotspot" at the image centre for the first
INSPECT capture it sees and nothing afterwards, so the E2E test can follow one defect through
API -> defect -> O&M task -> both apps. The model name says so ("e2e-test-double").

    python3 e2e/fake_ai.py 8199
"""

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

state = {"thermal_calls": 0}


def detections(modality: str) -> list[dict]:
    if modality != "thermal":
        return []
    state["thermal_calls"] += 1
    if state["thermal_calls"] != 1:
        return []
    return [{"class_name": "hotspot", "class_id": 0, "confidence": 0.5, "bbox": [300, 290, 340, 330],
             "measurements": {"area_px": 1600, "max_temp_c": 68.0, "median_temp_c": 46.0}}]


class Handler(BaseHTTPRequestHandler):
    def _json(self, body, code=200):
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):  # noqa: N802
        if self.path == "/health":
            return self._json({"status": "ok", "models": {"rgb": True, "thermal": True}})
        if self.path == "/models":
            return self._json([])
        return self._json({}, 404)

    def do_POST(self):  # noqa: N802
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        modality = "thermal" if b'name="modality"\r\n\r\nthermal' in body else "rgb"
        self._json({"model": {"name": f"e2e-test-double-{modality}", "version": "test"}, "modality": modality,
                    "image_size": [640, 640], "inference_ms": 1.0, "detections": detections(modality)})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8199), Handler).serve_forever()
