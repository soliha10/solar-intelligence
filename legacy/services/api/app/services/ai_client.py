"""HTTP client for the independent AI inference service (ai-service, docs/SIMULATION_SPEC.md §7).

Retries connection errors and 5xx responses with exponential backoff. The backend never runs
model code itself, so a future real-world model only needs to implement the same HTTP contract.
"""

import logging
import time
from typing import Any

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class AIServiceUnavailable(RuntimeError):
    pass


class AIServiceError(RuntimeError):
    pass


class AIClient:
    def __init__(self, base_url: str, timeout: float = 30.0, retries: int = 3, backoff: float = 0.5) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.retries = retries
        self.backoff = backoff

    def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        last: Exception | None = None
        for attempt in range(1, self.retries + 1):
            try:
                with httpx.Client(timeout=self.timeout) as client:
                    response = client.request(method, f"{self.base_url}{path}", **kwargs)
                if response.status_code >= 500:
                    raise AIServiceUnavailable(f"ИИ-сервис вернул ошибку {response.status_code}: {response.text[:200]}")
                return response
            except (httpx.TransportError, AIServiceUnavailable) as exc:
                last = exc
                logger.warning("AI service %s %s failed (attempt %s/%s): %s", method, path, attempt, self.retries, exc)
                if attempt < self.retries:
                    time.sleep(self.backoff * 2 ** (attempt - 1))
        raise AIServiceUnavailable(f"ИИ-сервис недоступен по адресу {self.base_url}: {last}")

    def detect(self, image: bytes, modality: str, conf: float | None = None) -> dict:
        data = {"modality": modality}
        if conf is not None:
            data["conf"] = str(conf)
        response = self._request("POST", "/detect", files={"file": ("capture.jpg", image, "image/jpeg")}, data=data)
        if response.status_code != 200:
            raise AIServiceError(f"Ошибка распознавания ИИ ({response.status_code}): {response.text[:300]}")
        return response.json()

    def models(self) -> list[dict]:
        response = self._request("GET", "/models")
        response.raise_for_status()
        return response.json()

    def metrics(self) -> dict:
        response = self._request("GET", "/metrics")
        if response.status_code == 404:
            return {}
        response.raise_for_status()
        return response.json()

    def health(self) -> dict:
        return self._request("GET", "/health").json()


_client: AIClient | None = None


def get_ai_client() -> AIClient:
    global _client
    if _client is None:
        _client = AIClient(get_settings().ai_service_url)
    return _client


def set_ai_client(client: AIClient | None) -> None:
    """Override the client (tests)."""
    global _client
    _client = client
