"""Unit tests for EmbeddingService, vector validation, LRU cache, profile formatter, and query parser."""

from __future__ import annotations

import sys
import types
from pathlib import Path
from typing import Any, Iterable

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings
from app.services.embedding_service import (
    BGE_QUERY_INSTRUCTION,
    EMBEDDING_DIMENSION,
    EmbeddingService,
    cosine_similarity,
    normalize_embedding,
)
from app.utils.profile_formatter import compute_profile_text_hash, format_mentor_profile
from app.utils.query_parser import parse_student_query


class MockEmbeddingBackend:
    """Deterministic test double recording calls without using hash pseudo-embeddings in production."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, list[str]]] = []

    def _encode_one(self, text: str) -> np.ndarray:
        vec = np.zeros(EMBEDDING_DIMENSION, dtype=np.float32)
        lowered = text.lower()
        if "backend" in lowered or "fastapi" in lowered or "database" in lowered:
            vec[0] = 1.0
        elif "frontend" in lowered or "react" in lowered:
            vec[1] = 1.0
        elif "machine learning" in lowered or "ai" in lowered:
            vec[2] = 1.0
        else:
            vec[3] = 1.0
        vec[4] = 0.01 * max(1, len(text) % 10)
        return vec / np.linalg.norm(vec)

    def embed(
        self,
        documents: str | Iterable[str],
        batch_size: int = 256,
        parallel: int | None = None,
        **kwargs: Any,
    ) -> Iterable[np.ndarray]:
        docs = [documents] if isinstance(documents, str) else list(documents)
        self.calls.append(("embed", docs))
        return [self._encode_one(d) for d in docs]

    def passage_embed(self, texts: Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        docs = list(texts)
        self.calls.append(("passage_embed", docs))
        return [self._encode_one(d) for d in docs]

    def query_embed(self, query: str | Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        queries = [query] if isinstance(query, str) else list(query)
        self.calls.append(("query_embed", queries))
        return [self._encode_one(q) for q in queries]


def test_normalize_and_validation_rejects_invalid_vectors() -> None:
    raw = np.array([3.0, 4.0] + [0.0] * (EMBEDDING_DIMENSION - 2), dtype=np.float64)
    normed = normalize_embedding(raw)
    assert normed.shape == (EMBEDDING_DIMENSION,)
    assert normed.dtype == np.float32
    assert np.isclose(np.linalg.norm(normed), 1.0, atol=1e-5)

    with pytest.raises(ValueError):
        normalize_embedding(np.ones(128, dtype=np.float32))

    with pytest.raises(ValueError):
        normalize_embedding(np.zeros(EMBEDDING_DIMENSION, dtype=np.float32))

    nan_vec = np.ones(EMBEDDING_DIMENSION, dtype=np.float32)
    nan_vec[0] = np.nan
    with pytest.raises(ValueError):
        normalize_embedding(nan_vec)

    inf_vec = np.ones(EMBEDDING_DIMENSION, dtype=np.float32)
    inf_vec[10] = np.inf
    with pytest.raises(ValueError):
        normalize_embedding(inf_vec)


def test_model_initialization_can_download_once_when_cache_is_missing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    constructor_calls: list[dict[str, Any]] = []

    class FakeTextEmbedding:
        def __init__(self, **kwargs: Any) -> None:
            constructor_calls.append(kwargs)

    fake_fastembed = types.ModuleType("fastembed")
    fake_fastembed.TextEmbedding = FakeTextEmbedding  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "fastembed", fake_fastembed)

    cache_dir = tmp_path / "missing-model-cache"
    settings = Settings(model_cache_dir=cache_dir, allow_model_download_on_startup=True)
    service = EmbeddingService(settings)
    service.initialize()
    service.initialize()

    assert cache_dir.is_dir()
    assert len(constructor_calls) == 1
    assert constructor_calls[0]["local_files_only"] is False
    assert constructor_calls[0]["cache_dir"] == str(cache_dir)


def test_raw_cosine_similarity_preserves_negative_values() -> None:
    a = np.zeros(EMBEDDING_DIMENSION, dtype=np.float32)
    b = np.zeros(EMBEDDING_DIMENSION, dtype=np.float32)
    a[0] = 1.0
    b[0] = -1.0
    sim = cosine_similarity(a, b)
    assert np.isclose(sim, -1.0, atol=1e-5)


def test_query_instruction_applied_once_and_not_to_documents() -> None:
    mock = MockEmbeddingBackend()
    svc = EmbeddingService(Settings(lru_cache_max_size=16), backend=mock)

    svc.embed_document("Python, FastAPI, SQL")
    svc.embed_query("backend mentor")
    svc.embed_query(f"{BGE_QUERY_INSTRUCTION}backend mentor duplicate check")

    doc_call = mock.calls[0]
    query_call_1 = mock.calls[1]
    query_call_2 = mock.calls[2]

    assert doc_call[0] == "passage_embed"
    assert not doc_call[1][0].startswith(BGE_QUERY_INSTRUCTION)

    assert query_call_1[0] == "query_embed"
    assert query_call_1[1][0] == f"{BGE_QUERY_INSTRUCTION}backend mentor"

    assert query_call_2[1][0].count(BGE_QUERY_INSTRUCTION) == 1


def test_empty_inputs_are_rejected_and_not_cached() -> None:
    mock = MockEmbeddingBackend()
    svc = EmbeddingService(Settings(lru_cache_max_size=8), backend=mock)

    for empty in ["", "   ", "\n\t"]:
        with pytest.raises(ValueError):
            svc.embed_document(empty)
        with pytest.raises(ValueError):
            svc.embed_query(empty)

    assert svc.get_model_info()["lru_cache"]["size"] == 0
    assert len(mock.calls) == 0


def test_lru_cache_eviction_and_immutability() -> None:
    mock = MockEmbeddingBackend()
    svc = EmbeddingService(Settings(lru_cache_max_size=2), backend=mock)

    v1 = svc.embed_document("first document")
    v1[0] = 999.0  # Mutate caller copy; must NOT corrupt cache
    v1_cached = svc.embed_document("first document")
    assert v1_cached[0] != 999.0

    svc.embed_document("second document")
    # Access first document again to refresh its LRU recency
    svc.embed_document("first document")
    # Inserting third should evict "second document"
    svc.embed_document("third document")

    calls_before = len(mock.calls)
    svc.embed_document("first document")
    assert len(mock.calls) == calls_before  # Hit!

    svc.embed_document("second document")
    assert len(mock.calls) == calls_before + 1  # Miss after eviction!


def test_profile_formatter_excludes_name_and_empty_fields() -> None:
    formatted = format_mentor_profile(
        {
            "name": "Priya Nair",
            "email": "priya@private.example.com",
            "skills": ["Python", "FastAPI", "SQL"],
            "interests": ["Backend Development", "Research"],
            "job_title": "Backend Engineer",
            "company": "Independent",  # placeholder skipped
            "department": "",  # empty skipped
            "graduation_year": 2021,
        }
    )
    assert "Priya" not in formatted
    assert "private.example.com" not in formatted
    assert "Department:" not in formatted
    assert "Mentor skills:\nPython, FastAPI, SQL." in formatted
    assert "Graduation year:\n2021." in formatted

    h1 = compute_profile_text_hash(formatted, "BAAI/bge-small-en-v1.5")
    h2 = compute_profile_text_hash(formatted + " ", "BAAI/bge-small-en-v1.5")
    assert h1 != h2


def test_student_query_parser_extracts_known_desired_goals_and_interests() -> None:
    parsed = parse_student_query(
        "I am a second-year CSE student interested in backend development. "
        "I know basic Python and C++, and I want to learn system design, databases, "
        "FastAPI and how to prepare for product-based company interviews."
    )
    assert "Python" in parsed.known_skills
    assert "C++" in parsed.known_skills
    assert "System Design" in parsed.desired_skills
    assert "Databases" in parsed.desired_skills
    assert "FastAPI" in parsed.desired_skills
    assert "Backend Software Engineer" in parsed.career_goals
    assert "Backend Development" in parsed.interests
