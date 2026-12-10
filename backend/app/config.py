"""Configuration settings for the ALMA semantic embedding and recommendation backend."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class RankingWeights:
    """Configurable hybrid ranking weights."""

    semantic_relevance: float = 0.65
    desired_skill_coverage: float = 0.20
    career_goal_alignment: float = 0.10
    interest_alignment: float = 0.05

    def normalized(self) -> "RankingWeights":
        total = (
            self.semantic_relevance
            + self.desired_skill_coverage
            + self.career_goal_alignment
            + self.interest_alignment
        )
        if total <= 0:
            return RankingWeights()
        return RankingWeights(
            semantic_relevance=self.semantic_relevance / total,
            desired_skill_coverage=self.desired_skill_coverage / total,
            career_goal_alignment=self.career_goal_alignment / total,
            interest_alignment=self.interest_alignment / total,
        )


@dataclass(frozen=True)
class Settings:
    """Application settings loaded from environment variables with safe defaults."""

    model_name: str = os.getenv("ALMA_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
    model_version: str = os.getenv("ALMA_EMBEDDING_MODEL_VERSION", "bge-small-en-v1.5-onnx-q")
    embedding_dimension: int = 384
    bge_query_instruction: str = "Represent this sentence for searching relevant passages: "
    model_cache_dir: Path = field(
        default_factory=lambda: Path(
            os.getenv("ALMA_MODEL_CACHE_DIR", str(BACKEND_ROOT / "models_cache"))
        ).resolve()
    )
    sqlite_db_path: Path = field(
        default_factory=lambda: Path(
            os.getenv("ALMA_SQLITE_DB_PATH", str(BACKEND_ROOT / "data" / "alma_profiles.db"))
        ).resolve()
    )
    allow_model_download_on_startup: bool = (
        os.getenv("ALMA_ALLOW_MODEL_DOWNLOAD", "false").strip().lower() == "true"
    )
    lru_cache_max_size: int = int(os.getenv("ALMA_EMBEDDING_CACHE_MAX_SIZE", "2048"))
    onnx_threads: int | None = (
        int(os.environ["ALMA_ONNX_THREADS"]) if os.getenv("ALMA_ONNX_THREADS") else None
    )
    default_top_k: int = 10
    max_top_k: int = 500
    default_weights: RankingWeights = field(default_factory=RankingWeights)
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            origin.strip()
            for origin in os.getenv(
                "ALMA_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
            ).split(",")
            if origin.strip()
        )
    )


def get_settings() -> Settings:
    return Settings()
