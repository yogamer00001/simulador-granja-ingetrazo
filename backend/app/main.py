from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import Settings, settings as default_settings
from app.routes.api import router as api_router
from app.services.ingetrazo_service import IngeTrazoService


def create_app(
    app_settings: Settings | None = None,
    service: IngeTrazoService | None = None,
) -> FastAPI:
    cfg = app_settings or default_settings
    app = FastAPI(
        title="AgroTrazo — IngeTrazo API Bridge",
        description=(
            "Middleware geométrico y topográfico que conecta el simulador agrícola "
            "isométrico con IngeTrazo (Mock / HTTP / Headless CLI)."
        ),
        version="1.0.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.settings = cfg
    app.state.ingetrazo_service = service or IngeTrazoService(cfg)
    app.include_router(api_router)
    return app


app = create_app()
