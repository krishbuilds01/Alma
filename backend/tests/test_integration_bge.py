"""Integration tests using the real locally cached BAAI/bge-small-en-v1.5 ONNX model."""

from __future__ import annotations

import sys
import json
from types import SimpleNamespace
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings
from app.main import create_app
from app.services.embedding_service import EmbeddingService, cosine_similarity
from app.routes.mentor_routes import health_check


def test_health_endpoint_returns_service_unavailable_when_not_ready() -> None:
    embedding_service = SimpleNamespace(is_loaded=False, get_model_info=lambda: {})
    recommendation_service = SimpleNamespace(
        db=SimpleNamespace(count_mentors=lambda: {"total_mentors": 0, "embedded_mentors": 0})
    )
    request = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(
                embedding_service=embedding_service,
                recommendation_service=recommendation_service,
            )
        )
    )

    response = health_check(request)
    payload = json.loads(response.body)
    assert response.status_code == 503
    assert payload["status"] == "degraded"
    assert payload["model_loaded"] is False
    assert payload["database_ok"] is True


def test_real_bge_embedding_properties_offline(tmp_path: Path) -> None:
    settings = Settings(
        sqlite_db_path=tmp_path / "bge_offline.db",
        allow_model_download_on_startup=False,
    )
    emb = EmbeddingService(settings)
    emb.initialize(allow_download=False)

    doc1 = emb.embed_document(
        "Mentor skills:\nPython, FastAPI, PostgreSQL, Backend Development.\n\n"
        "Interests:\nSystem Design, Distributed Systems."
    )
    doc2 = emb.embed_document(
        "Mentor skills:\nPython, FastAPI, PostgreSQL, Backend Development.\n\n"
        "Interests:\nSystem Design, Distributed Systems."
    )
    doc_backend_related = emb.embed_document(
        "Mentor skills:\nGo, SQL, Microservices, REST APIs.\n\nCareer experience and goals:\nBackend Software Engineer."
    )
    doc_unrelated = emb.embed_document(
        "Mentor skills:\nOil Painting, Pottery, Exhibition Curation.\n\nInterests:\nFine Arts."
    )

    assert doc1.shape == (384,)
    assert doc1.dtype == np.float32
    assert np.isclose(np.linalg.norm(doc1), 1.0, atol=1e-4)

    assert cosine_similarity(doc1, doc2) > 0.999
    assert cosine_similarity(doc1, doc_backend_related) > cosine_similarity(doc1, doc_unrelated)

    q_vec = emb.embed_query("I want to learn backend development, system design and database engineering.")
    assert q_vec.shape == (384,)
    assert q_vec.dtype == np.float32
    assert np.isclose(np.linalg.norm(q_vec), 1.0, atol=1e-4)


def test_fastapi_e2e_with_real_bge_model(tmp_path: Path) -> None:
    db_file = tmp_path / "e2e_profiles.db"
    settings = Settings(
        sqlite_db_path=db_file,
        allow_model_download_on_startup=False,
    )
    app = create_app(settings)

    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["model_loaded"] is True

        sync_payload = {
            "mentors": [
                {
                    "external_id": "mentor-a",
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
                    "external_id": "mentor-b",
                    "name": "Mentor B",
                    "skills": ["React", "JavaScript", "CSS", "UI/UX"],
                    "interests": ["Frontend Development"],
                    "career_goals": "Frontend Engineer",
                    "job_title": "Frontend Engineer",
                    "department": "CSE",
                    "graduation_year": 2022,
                    "mentee_slots": 2,
                    "max_mentees": 2,
                    "active_mentees": 0,
                },
                {
                    "external_id": "mentor-c",
                    "name": "Mentor C",
                    "skills": ["Python", "Machine Learning", "TensorFlow"],
                    "interests": ["AI", "Deep Learning"],
                    "career_goals": "Machine Learning Engineer",
                    "job_title": "Machine Learning Engineer",
                    "department": "CSE",
                    "graduation_year": 2020,
                    "mentee_slots": 2,
                    "max_mentees": 2,
                    "active_mentees": 0,
                },
                {
                    "external_id": "mentor-full",
                    "name": "Full Mentor",
                    "skills": ["Python", "FastAPI", "PostgreSQL"],
                    "interests": ["System Design"],
                    "career_goals": "Staff Backend Engineer",
                    "mentee_slots": 0,
                    "max_mentees": 2,
                    "active_mentees": 2,
                },
            ]
        }
        sync_res = client.post("/api/mentors/sync", json=sync_payload)
        assert sync_res.status_code == 200
        assert sync_res.json()["reembedded"] == 4

        # Second sync with unchanged profiles must skip all re-embeddings
        sync_res_2 = client.post("/api/mentors/sync", json=sync_payload)
        assert sync_res_2.status_code == 200
        assert sync_res_2.json()["reembedded"] == 0

        # Query 1: Backend developer
        r1 = client.post("/api/mentors/search", json={"query": "I want to become a backend developer."}).json()
        assert r1["results"][0]["name"] == "Mentor A"
        assert all(item["name"] != "Full Mentor" for item in r1["results"])
        assert -1.0 <= r1["results"][0]["similarity_score"] <= 1.0

        # Query 2: Databases & system design
        r2 = client.post("/api/mentors/search", json={"query": "I want to learn databases and system design."}).json()
        assert r2["results"][0]["name"] == "Mentor A"

        # Query 3: AI & Machine Learning
        r3 = client.post(
            "/api/mentors/search",
            json={"query": "I am interested in artificial intelligence and machine learning."},
        ).json()
        assert r3["results"][0]["name"] == "Mentor C"

        # Query 4: Frontend developer
        r4 = client.post("/api/mentors/search", json={"query": "I want to become a frontend developer."}).json()
        assert r4["results"][0]["name"] == "Mentor B"

        # Natural-language complex query
        r_nl = client.post(
            "/api/mentors/search",
            json={
                "query": (
                    "I am a second-year CSE student interested in backend development. "
                    "I know basic Python and C++, and I want to learn system design, databases, "
                    "FastAPI and how to prepare for product-based company interviews."
                ),
                "top_k": 5,
            },
        ).json()
        assert r_nl["results"][0]["name"] == "Mentor A"
        assert "FastAPI" in r_nl["results"][0]["matched_skills"]
