from __future__ import annotations

import hmac
import logging
import os
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app.models.profile import (
    EmbeddingVectorResponse,
    MentorSearchRequest,
    MentorSearchResponse,
    MentorSyncRequest,
    TextEmbedRequest,
)
from app.services.embedding_service import EmbeddingService
from app.services.recommendation_service import RecommendationService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["mentors", "embeddings"])


def _is_production() -> bool:
    env = ""
    for key in ("ENVIRONMENT", "APP_ENV", "NODE_ENV", "ENV", "RAILWAY_ENVIRONMENT"):
        env = os.getenv(key, "").strip().lower()
        if env:
            break
    return (
        env in ("production", "prod", "staging")
        or os.getenv("RENDER", "").strip().lower() == "true"
        or bool(os.getenv("VERCEL") or os.getenv("FLY_APP_NAME") or os.getenv("DYNO"))
    )


def _verify_internal_secret(request: Request) -> None:
    expected = os.getenv("ALMA_ML_INTERNAL_SECRET", "").strip()
    require_auth = _is_production() or os.getenv(
        "ALMA_ML_REQUIRE_AUTH", ""
    ).strip().lower() == "true"
    if not expected:
        if require_auth:
            raise HTTPException(
                status_code=503,
                detail="Internal service authentication is required but ALMA_ML_INTERNAL_SECRET is not configured.",
            )
        return
    provided = request.headers.get("x-alma-internal-secret", "")
    if not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=403, detail="Forbidden: Invalid internal service secret.")


def _get_services(request: Request) -> tuple[EmbeddingService, RecommendationService]:
    _verify_internal_secret(request)
    emb: EmbeddingService | None = getattr(request.app.state, "embedding_service", None)
    rec: RecommendationService | None = getattr(request.app.state, "recommendation_service", None)
    if emb is None or rec is None:
        raise HTTPException(
            status_code=503,
            detail="Embedding and recommendation services are not initialized.",
        )
    return emb, rec


@router.get("/health")
def health_check(request: Request) -> JSONResponse:
    emb: EmbeddingService | None = getattr(request.app.state, "embedding_service", None)
    rec: RecommendationService | None = getattr(request.app.state, "recommendation_service", None)
    db_ok = True
    try:
        if rec is not None:
            rec.db.count_mentors()
    except Exception:
        logger.exception("Health check database query failed")
        db_ok = False
    payload = {
        "status": "ok" if (emb is not None and emb.is_loaded and db_ok) else "degraded",
        "model_loaded": bool(emb and emb.is_loaded),
        "database_ok": db_ok,
    }
    return JSONResponse(
        content=payload,
        status_code=200 if payload["status"] == "ok" else 503,
    )


@router.get("/model-info")
def model_info(request: Request) -> dict[str, Any]:
    emb, _ = _get_services(request)
    return emb.get_model_info()


@router.post("/mentors/search", response_model=MentorSearchResponse)
def search_mentors(payload: MentorSearchRequest, request: Request) -> MentorSearchResponse:
    _, rec = _get_services(request)
    try:
        return rec.search_mentors(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Error during mentor semantic search")
        raise HTTPException(status_code=500, detail="Internal error during mentor search.") from exc


@router.post("/mentors/sync")
def sync_mentors(payload: MentorSyncRequest, request: Request) -> dict[str, Any]:
    emb, rec = _get_services(request)
    synced_count = 0
    reembedded_count = 0
    results: list[dict[str, Any]] = []

    try:
        results = rec.db.upsert_mentor_profiles_batch(
            [mentor.model_dump() for mentor in payload.mentors],
            emb,
            force_reembed=payload.force_reembed,
        )
        synced_count = len(results)
        reembedded_count = sum(1 for res in results if res.get("reembedded"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Error syncing mentor profiles")
        raise HTTPException(status_code=500, detail="Failed to sync mentor profiles.") from exc

    return {
        "synced": synced_count,
        "reembedded": reembedded_count,
        "skipped_unchanged": synced_count - reembedded_count,
        "results": results,
    }


@router.delete("/mentors/{external_id}")
def deactivate_mentor(external_id: str, request: Request) -> dict[str, Any]:
    _, rec = _get_services(request)
    return {"deactivated": rec.db.deactivate_mentors([external_id])}


@router.post("/mentors/deactivate")
def deactivate_mentors(payload: dict[str, Any], request: Request) -> dict[str, Any]:
    _, rec = _get_services(request)
    ids = payload.get("external_ids")
    if not isinstance(ids, list) or not ids:
        raise HTTPException(status_code=400, detail="external_ids must be a non-empty list.")
    return {"deactivated": rec.db.deactivate_mentors([str(i) for i in ids[:5000]])}


@router.post("/mentors/reembed")
def reembed_mentors(request: Request, force: bool = False) -> dict[str, Any]:
    emb, rec = _get_services(request)
    try:
        stats = rec.db.reembed_outdated_profiles(emb, force=force)
        return {"status": "ok", **stats}
    except Exception as exc:
        logger.exception("Error during batch re-embedding")
        raise HTTPException(status_code=500, detail="Failed to re-embed mentor profiles.") from exc


@router.post("/embeddings/query", response_model=EmbeddingVectorResponse)
def embed_query_endpoint(payload: TextEmbedRequest, request: Request) -> EmbeddingVectorResponse:
    emb, _ = _get_services(request)
    try:
        vec = emb.embed_query(payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return EmbeddingVectorResponse(
        embedding=vec.tolist(),
        dimension=int(vec.shape[0]),
        dtype=str(vec.dtype),
        model_name=emb.model_name,
        query_instruction_applied=True,
    )


@router.post("/embeddings/document", response_model=EmbeddingVectorResponse)
def embed_document_endpoint(payload: TextEmbedRequest, request: Request) -> EmbeddingVectorResponse:
    emb, _ = _get_services(request)
    try:
        vec = emb.embed_document(payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return EmbeddingVectorResponse(
        embedding=vec.tolist(),
        dimension=int(vec.shape[0]),
        dtype=str(vec.dtype),
        model_name=emb.model_name,
        query_instruction_applied=False,
    )
