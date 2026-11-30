from app.core.config import get_settings
from app.diagnostics.base import Detection, DiagnosticsProvider, ImageInput, ProviderUnavailableError
from app.diagnostics.demo import DemoDiagnosticsProvider
from app.diagnostics.model_provider import FutureModelDiagnosticsProvider

__all__ = [
    "Detection",
    "DiagnosticsProvider",
    "ImageInput",
    "ProviderUnavailableError",
    "get_diagnostics_provider",
]


def get_diagnostics_provider() -> DiagnosticsProvider:
    settings = get_settings()
    if settings.diagnostics_provider == "ai_service":
        from app.diagnostics.ai_service import AIServiceDiagnosticsProvider  # avoids import cycle

        return AIServiceDiagnosticsProvider()
    if settings.diagnostics_provider == "demo":
        return DemoDiagnosticsProvider()
    if settings.diagnostics_provider == "model":
        return FutureModelDiagnosticsProvider(settings.diagnostics_model_path)
    raise ProviderUnavailableError(f"Неизвестный провайдер диагностики '{settings.diagnostics_provider}'")
