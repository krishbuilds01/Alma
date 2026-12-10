"""FastAPI application entrypoint with lifespan-managed BGE model initialization."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.database.db import MentorDatabase
from app.routes.mentor_routes import router as mentor_router
from app.services.embedding_service import EmbeddingService
from app.services.recommendation_service import RecommendationService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logger.info("Starting ALMA Semantic Recommendation Service...")
        db = MentorDatabase(cfg.sqlite_db_path)
        embedding_service = EmbeddingService(cfg)
        try:
            embedding_service.initialize(allow_download=cfg.allow_model_download_on_startup)
        except Exception as exc:
            logger.error(
                "Failed to load local BGE model from %s. Run `python scripts/download_model.py` first. Error: %s",
                cfg.model_cache_dir,
                exc,
            )
            raise

        # Lazily migrate/re-embed only outdated or unembedded rows once at startup
        reembed_stats = db.reembed_outdated_profiles(embedding_service, force=False)
        logger.info("Startup embedding audit: %s", reembed_stats)

        app.state.settings = cfg
        app.state.db = db
        app.state.embedding_service = embedding_service
        app.state.recommendation_service = RecommendationService(db, embedding_service, cfg)
        yield
        logger.info("Shutting down ALMA Semantic Recommendation Service.")

    app = FastAPI(
        title="ALMA Semantic Embedding & Recommendation API",
        version="1.0.0",
        description="Lightweight BAAI/bge-small-en-v1.5 ONNX CPU semantic search service for ALMA.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    app.include_router(mentor_router)
    return app


app = create_app()
