import logging

from fastapi import APIRouter, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import analytics, auth, inspections, plants, records, scada, twin, users
from app.core.config import get_settings
from app.core.storage import StorageError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description=(
            "API for the Solar Intelligence Platform MVP. Drone missions are **simulated** in the browser; "
            "detections come from YOLO models **trained only on synthetic data** (ai-service)."
        ),
        openapi_url=f"{settings.api_prefix}/openapi.json",
        docs_url=f"{settings.api_prefix}/docs",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(StorageError)
    async def storage_error(_: Request, exc: StorageError) -> JSONResponse:
        logging.getLogger("storage").warning("Storage error: %s", exc)
        return JSONResponse(status_code=status.HTTP_404_NOT_FOUND, content={"detail": "Сохранённый файл недоступен"})

    api = APIRouter(prefix=settings.api_prefix)

    @api.get("/health", tags=["meta"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    for router in (
        auth.router,
        users.router,
        plants.router,
        inspections.router,
        records.images_router,
        records.defects_router,
        records.maintenance_router,
        records.reports_router,
        records.map_router,
        records.dashboard_router,
        records.activity_router,
        records.meta_router,
        twin.twin_router,
        twin.missions_router,
        twin.captures_router,
        twin.ai_router,
        twin.demo_router,
        twin.ws_router,
        scada.router,
        analytics.router,
        analytics.scada_router,
        analytics.crews_router,
        analytics.scenario_router,
    ):
        api.include_router(router)
    app.include_router(api)
    return app


app = create_app()
