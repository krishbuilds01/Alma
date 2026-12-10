"""Unit tests for SQLite persistence, schema migration, and two-stage hybrid recommendation."""

from __future__ import annotations

import sqlite3
import sys
from pathlib import Path
from typing import Any, Iterable

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings
from app.database.db import MentorDatabase
from app.models.profile import MentorSearchRequest, SearchFilters
from app.services.embedding_service import EMBEDDING_DIMENSION, EmbeddingService
from app.services.recommendation_service import RecommendationService


class DomainMockBackend:
    """Orthogonal domain basis mock for deterministic ranking unit tests."""

    def __init__(self) -> None:
        self.doc_embed_calls = 0
        self.query_embed_calls = 0

    def _encode(self, text: str) -> np.ndarray:
        t = text.lower()
        vec = np.zeros(EMBEDDING_DIMENSION, dtype=np.float32)
        if any(k in t for k in ("fastapi", "postgresql", "backend", "distributed systems", "database", "system design")):
            vec[0] = 1.0
        if any(k in t for k in ("react", "javascript", "css", "ui/ux", "frontend")):
            vec[1] = 1.0
        if any(k in t for k in ("machine learning", "tensorflow", "deep learning", "artificial intelligence", "ai")):
            vec[2] = 1.0
        if np.linalg.norm(vec) == 0:
            vec[3] = 1.0
        return (vec / np.linalg.norm(vec)).astype(np.float32)

    def embed(
        self,
        documents: str | Iterable[str],
        batch_size: int = 256,
        parallel: int | None = None,
        **kwargs: Any,
    ) -> Iterable[np.ndarray]:
        docs = [documents] if isinstance(documents, str) else list(documents)
        self.doc_embed_calls += len(docs)
        return [self._encode(d) for d in docs]

    def passage_embed(self, texts: Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        docs = list(texts)
        self.doc_embed_calls += len(docs)
        return [self._encode(d) for d in docs]

    def query_embed(self, query: str | Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        queries = [query] if isinstance(query, str) else list(query)
        self.query_embed_calls += len(queries)
        return [self._encode(q) for q in queries]


def _seed_three_mentors(db: MentorDatabase, emb: EmbeddingService) -> None:
    mentors = [
        {
            "external_id": "mentor_a",
            "name": "Mentor A",
            "skills": ["Python", "FastAPI", "PostgreSQL", "Backend Development"],
            "interests": ["System Design", "Distributed Systems"],
            "career_goals": "Backend Software Engineer",
            "job_title": "Backend Software Engineer",
            "department": "CSE",
            "graduation_year": 2021,
            "mentee_slots": 2,
            "max_mentees": 3,
            "active_mentees": 1,
        },
        {
            "external_id": "mentor_b",
            "name": "Mentor B",
            "skills": ["React", "JavaScript", "CSS", "UI/UX"],
            "interests": ["Frontend Development"],
            "career_goals": "Frontend Engineer",
            "job_title": "Frontend Engineer",
            "department": "IT",
            "graduation_year": 2022,
            "mentee_slots": 3,
            "max_mentees": 3,
            "active_mentees": 0,
        },
        {
            "external_id": "mentor_c",
            "name": "Mentor C",
            "skills": ["Python", "Machine Learning", "TensorFlow"],
            "interests": ["AI", "Deep Learning"],
            "career_goals": "Machine Learning Engineer",
            "job_title": "Machine Learning Engineer",
            "department": "ECE",
            "graduation_year": 2020,
            "mentee_slots": 2,
            "max_mentees": 2,
            "active_mentees": 0,
        },
    ]
    for m in mentors:
        db.upsert_mentor_profile(m, emb)


def test_sqlite_backward_compatible_migration_preserves_data(tmp_path: Path) -> None:
    db_file = tmp_path / "legacy.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute(
        """
        CREATE TABLE profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            skills TEXT,
            interests TEXT,
            career_goals TEXT,
            department TEXT,
            graduation_year INTEGER,
            mentee_slots INTEGER,
            embedding BLOB
        );
        """
    )
    conn.execute(
        "INSERT INTO profiles (name, skills, interests, career_goals, department, graduation_year, mentee_slots) "
        "VALUES (?, ?, ?, ?, ?, ?, ?);",
        ("Legacy Mentor", "Python, FastAPI, SQL", "System Design", "Backend Engineer", "CSE", 2021, 2),
    )
    conn.commit()
    conn.close()

    backend = DomainMockBackend()
    settings = Settings(sqlite_db_path=db_file, lru_cache_max_size=64)
    emb = EmbeddingService(settings, backend=backend)
    db = MentorDatabase(db_file)
    assert "embedding_model" in db.last_migration_info["added_columns"]
    assert "profile_text_hash" in db.last_migration_info["added_columns"]

    reembed_stats = db.reembed_outdated_profiles(emb)
    assert reembed_stats["reembedded"] == 1

    rec = db.get_profile_by_id(1)
    assert rec is not None
    assert rec["name"] == "Legacy Mentor"
    assert rec["embedding"].shape == (384,)
    assert rec["embedding"].dtype == np.float32
    assert rec["embedding_dimension"] == 384


def test_search_does_not_recompute_mentor_embeddings_and_ranks_correctly(tmp_path: Path) -> None:
    db_file = tmp_path / "alma_test.db"
    backend = DomainMockBackend()
    settings = Settings(sqlite_db_path=db_file, lru_cache_max_size=64)
    emb = EmbeddingService(settings, backend=backend)
    db = MentorDatabase(db_file)

    _seed_three_mentors(db, emb)
    assert backend.doc_embed_calls == 3

    # Re-upserting unchanged mentor must NOT re-embed
    res = db.upsert_mentor_profile(
        {
            "external_id": "mentor_a",
            "name": "Mentor A",
            "skills": ["Python", "FastAPI", "PostgreSQL", "Backend Development"],
            "interests": ["System Design", "Distributed Systems"],
            "career_goals": "Backend Software Engineer",
            "job_title": "Backend Software Engineer",
            "department": "CSE",
            "graduation_year": 2021,
            "mentee_slots": 2,
            "max_mentees": 3,
            "active_mentees": 1,
        },
        emb,
    )
    assert res["reembedded"] is False
    assert backend.doc_embed_calls == 3

    service = RecommendationService(db, emb, settings)
    doc_calls_before_search = backend.doc_embed_calls

    q1 = service.search_mentors(MentorSearchRequest(query="I want to become a backend developer."))
    assert q1.results[0].name == "Mentor A"
    assert backend.doc_embed_calls == doc_calls_before_search  # ZERO mentor re-embedding!

    q2 = service.search_mentors(MentorSearchRequest(query="I want to learn databases and system design."))
    assert q2.results[0].name == "Mentor A"

    q3 = service.search_mentors(
        MentorSearchRequest(query="I am interested in artificial intelligence and machine learning.")
    )
    assert q3.results[0].name == "Mentor C"

    q4 = service.search_mentors(MentorSearchRequest(query="I want to become a frontend developer."))
    assert q4.results[0].name == "Mentor B"

    # Cross-department mentors are NOT excluded unless explicitly requested in filters
    assert q3.eligible_candidates == 3
    filtered = service.search_mentors(
        MentorSearchRequest(
            query="I want to learn backend development.",
            filters=SearchFilters(department="CSE"),
        )
    )
    assert filtered.eligible_candidates == 1
    assert filtered.results[0].department == "CSE"

    # Industry alias filtering ("FinTech" -> "Financial Technology") & candidate_external_ids scoping
    db.upsert_mentor_profile(
        {
            "external_id": "mentor_fintech",
            "role": "alumni",
            "name": "FinTech Alumni",
            "skills": ["Go", "PostgreSQL"],
            "interests": ["Backend Development"],
            "industry": "Financial Technology",
            "mentee_slots": 2,
        },
        emb,
    )
    fintech_res = service.search_mentors(
        MentorSearchRequest(
            query="backend engineer",
            filters=SearchFilters(industry="FinTech"),
            candidate_external_ids=["mentor_fintech", "mentor_a"],
        )
    )
    assert fintech_res.eligible_candidates == 1
    assert fintech_res.results[0].external_id == "mentor_fintech"
