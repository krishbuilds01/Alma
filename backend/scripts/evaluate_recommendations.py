"""Evaluation benchmark script computing Precision@5, Recall@5, NDCG@5, and MRR.

Evaluates the real BAAI/bge-small-en-v1.5 ONNX recommendation engine on a labelled
student-mentor relevance dataset, and compares against the legacy hash-based
implementation from git HEAD when available.
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import RankingWeights, Settings
from app.database.db import MentorDatabase
from app.models.profile import MentorSearchRequest
from app.services.embedding_service import EmbeddingService
from app.services.recommendation_service import RecommendationService
from app.utils.profile_formatter import format_mentor_profile

CORPUS: list[dict[str, Any]] = [
    {
        "external_id": "m_backend_1",
        "name": "Mentor Backend FastAPI",
        "skills": ["Python", "FastAPI", "PostgreSQL", "Backend Development", "REST APIs"],
        "interests": ["System Design", "Distributed Systems", "Database Engineering"],
        "career_goals": "Backend Software Engineer building scalable microservices",
        "job_title": "Backend Software Engineer",
        "company": "Stripe",
        "industry": "Financial Technology",
        "department": "CSE",
        "graduation_year": 2020,
        "mentee_slots": 3,
    },
    {
        "external_id": "m_backend_2",
        "name": "Mentor Distributed Go",
        "skills": ["Go", "Kubernetes", "Docker", "PostgreSQL", "System Design", "Kafka"],
        "interests": ["Distributed Systems", "Cloud Infrastructure", "Backend Development"],
        "career_goals": "Staff Infrastructure and Backend Engineer",
        "job_title": "Staff Distributed Systems Engineer",
        "company": "Uber",
        "industry": "Technology",
        "department": "CSE",
        "graduation_year": 2018,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_backend_3",
        "name": "Mentor Java Spring",
        "skills": ["Java", "Spring Boot", "MySQL", "Microservices", "System Design"],
        "interests": ["Backend Development", "Interview Preparation"],
        "career_goals": "Senior Backend Engineer at product company",
        "job_title": "Senior Backend Engineer",
        "company": "Amazon",
        "industry": "E-Commerce",
        "department": "IT",
        "graduation_year": 2019,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_frontend_1",
        "name": "Mentor Frontend React",
        "skills": ["React", "TypeScript", "JavaScript", "CSS", "HTML", "UI/UX"],
        "interests": ["Frontend Development", "Design Systems"],
        "career_goals": "Senior Frontend Engineer",
        "job_title": "Senior Frontend Engineer",
        "company": "Vercel",
        "industry": "Technology",
        "department": "CSE",
        "graduation_year": 2021,
        "mentee_slots": 3,
    },
    {
        "external_id": "m_frontend_2",
        "name": "Mentor UI Design",
        "skills": ["Figma", "UI/UX", "Design Systems", "CSS", "React"],
        "interests": ["Frontend Development", "Product Design"],
        "career_goals": "Staff Product Designer and UI Engineer",
        "job_title": "Staff Product Designer",
        "company": "Figma",
        "industry": "Design",
        "department": "Design",
        "graduation_year": 2019,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_ml_1",
        "name": "Mentor AI Research",
        "skills": ["Python", "Machine Learning", "Deep Learning", "PyTorch", "NLP"],
        "interests": ["Artificial Intelligence", "Research", "Large Language Models"],
        "career_goals": "Machine Learning Scientist",
        "job_title": "Applied AI Scientist",
        "company": "DeepMind",
        "industry": "Artificial Intelligence",
        "department": "CSE",
        "graduation_year": 2019,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_ml_2",
        "name": "Mentor ML Platform",
        "skills": ["Python", "Machine Learning", "TensorFlow", "SQL", "Data Science"],
        "interests": ["Artificial Intelligence", "Deep Learning"],
        "career_goals": "Machine Learning Engineer",
        "job_title": "Machine Learning Engineer",
        "company": "Netflix",
        "industry": "Artificial Intelligence",
        "department": "ECE",
        "graduation_year": 2020,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_data_1",
        "name": "Mentor Data Engineering",
        "skills": ["Python", "SQL", "Apache Spark", "PostgreSQL", "Databases"],
        "interests": ["Database Engineering", "Data Science"],
        "career_goals": "Lead Data Platform Engineer",
        "job_title": "Senior Data Engineer",
        "company": "Databricks",
        "industry": "Data Science",
        "department": "CSE",
        "graduation_year": 2018,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_sec_1",
        "name": "Mentor Cybersecurity",
        "skills": ["Cybersecurity", "Cloud Security", "Linux", "Python"],
        "interests": ["Network Security", "Threat Modeling"],
        "career_goals": "Lead Security Architect",
        "job_title": "Security Architect",
        "company": "CrowdStrike",
        "industry": "Cybersecurity",
        "department": "ECE",
        "graduation_year": 2017,
        "mentee_slots": 2,
    },
    {
        "external_id": "m_pm_1",
        "name": "Mentor Product",
        "skills": ["Product Management", "Product Strategy", "SQL"],
        "interests": ["Product Development", "Career Mentorship"],
        "career_goals": "Group Product Manager",
        "job_title": "Group Product Manager",
        "company": "Airbnb",
        "industry": "Product Management",
        "department": "MBA",
        "graduation_year": 2018,
        "mentee_slots": 2,
    },
]

# Labelled relevance dataset: graded relevance (2 = highly relevant, 1 = relevant, 0 = irrelevant)
LABELLED_QUERIES: list[dict[str, Any]] = [
    {
        "query": "I am a second-year CSE student interested in backend development. I know basic Python and C++, and I want to learn system design, databases, FastAPI and how to prepare for product-based company interviews.",
        "relevance": {"m_backend_1": 2, "m_backend_2": 2, "m_backend_3": 2, "m_data_1": 1},
    },
    {
        "query": "I want to become a backend developer and build REST APIs with SQL.",
        "relevance": {"m_backend_1": 2, "m_backend_2": 2, "m_backend_3": 2, "m_data_1": 1},
    },
    {
        "query": "I want to learn databases and system design for scalable architectures.",
        "relevance": {"m_backend_2": 2, "m_backend_1": 2, "m_data_1": 2, "m_backend_3": 1},
    },
    {
        "query": "I am interested in artificial intelligence, deep learning, and machine learning engineering.",
        "relevance": {"m_ml_1": 2, "m_ml_2": 2},
    },
    {
        "query": "I want to become a frontend developer working with React, TypeScript, and UI/UX.",
        "relevance": {"m_frontend_1": 2, "m_frontend_2": 2},
    },
    {
        "query": "Looking for mentorship on cloud security, threat modeling, and cybersecurity careers.",
        "relevance": {"m_sec_1": 2},
    },
    {
        "query": "I want to transition into product management and product strategy.",
        "relevance": {"m_pm_1": 2},
    },
]


def compute_ir_metrics(ranked_ids: list[str], relevance: dict[str, int], k: int = 5) -> dict[str, float]:
    top_k = ranked_ids[:k]
    relevant_total = sum(1 for v in relevance.values() if v > 0)
    hits = sum(1 for mid in top_k if relevance.get(mid, 0) > 0)
    precision = hits / k
    recall = hits / relevant_total if relevant_total > 0 else 0.0

    dcg = 0.0
    for idx, mid in enumerate(top_k):
        rel = relevance.get(mid, 0)
        if rel > 0:
            dcg += (2**rel - 1) / math.log2(idx + 2)

    ideal_rels = sorted((v for v in relevance.values() if v > 0), reverse=True)[:k]
    idcg = sum((2**rel - 1) / math.log2(idx + 2) for idx, rel in enumerate(ideal_rels))
    ndcg = dcg / idcg if idcg > 0 else 0.0

    rr = 0.0
    for idx, mid in enumerate(ranked_ids):
        if relevance.get(mid, 0) > 0:
            rr = 1.0 / (idx + 1)
            break

    return {"precision@5": precision, "recall@5": recall, "ndcg@5": ndcg, "mrr": rr}


def evaluate_old_hash_baseline_from_git() -> dict[str, float] | None:
    """Run the archived git HEAD hash-based embedding implementation (if in git history) for comparison."""
    repo_root = Path(__file__).resolve().parent.parent.parent
    try:
        old_ts = subprocess.check_output(
            ["git", "show", "HEAD:src/lib/recommendation/embedding.ts"],
            cwd=str(repo_root),
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        return None

    # Execute old hash embedding purely in an isolated temp script via tsx for apples-to-apples cosine comparison
    mentor_docs = {
        m["external_id"]: format_mentor_profile(m) for m in CORPUS
    }
    eval_payload = {
        "mentor_docs": mentor_docs,
        "queries": [item["query"] for item in LABELLED_QUERIES],
    }
    driver = f"""
{old_ts}
const payload = {json.dumps(eval_payload)};
const results = payload.queries.map((q) => {{
  const qVec = getDenseEmbedding(q, true);
  const scored = Object.entries(payload.mentor_docs).map(([id, doc]) => ({{
    id,
    sim: computeCosineSimilarity(qVec, getDenseEmbedding(doc, false)),
  }}));
  scored.sort((a, b) => b.sim - a.sim);
  return scored.map((s) => s.id);
}});
console.log(JSON.stringify(results));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".ts", delete=False, encoding="utf-8") as tmp:
        tmp.write(driver)
        tmp_path = Path(tmp.name)

    try:
        out = subprocess.check_output(
            ["npx", "tsx", str(tmp_path)],
            cwd=str(repo_root),
            text=True,
            shell=True,
        )
        ranked_lists = json.loads(out.strip().splitlines()[-1])
        agg = {"precision@5": 0.0, "recall@5": 0.0, "ndcg@5": 0.0, "mrr": 0.0}
        for item, ranked_ids in zip(LABELLED_QUERIES, ranked_lists):
            m = compute_ir_metrics(ranked_ids, item["relevance"], k=5)
            for key in agg:
                agg[key] += m[key]
        n = len(LABELLED_QUERIES)
        return {k: v / n for k, v in agg.items()}
    except Exception:
        return None
    finally:
        tmp_path.unlink(missing_ok=True)


def run_evaluation() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        settings = Settings(
            sqlite_db_path=Path(tmp_dir) / "eval.db",
            allow_model_download_on_startup=False,
        )
        emb = EmbeddingService(settings)
        emb.initialize(allow_download=False)
        db = MentorDatabase(settings.sqlite_db_path)

        for mentor in CORPUS:
            db.upsert_mentor_profile(mentor, emb)

        rec_service = RecommendationService(db, emb, settings)

        def eval_mode(weights: RankingWeights) -> tuple[dict[str, float], float]:
            agg = {"precision@5": 0.0, "recall@5": 0.0, "ndcg@5": 0.0, "mrr": 0.0}
            total_ms = 0.0
            for item in LABELLED_QUERIES:
                res = rec_service.search_mentors(
                    MentorSearchRequest(
                        query=item["query"],
                        top_k=10,
                        weights={
                            "semantic_relevance": weights.semantic_relevance,
                            "desired_skill_coverage": weights.desired_skill_coverage,
                            "career_goal_alignment": weights.career_goal_alignment,
                            "interest_alignment": weights.interest_alignment,
                        },
                    )
                )
                total_ms += res.timing_ms
                ranked_ids = [r.external_id or str(r.mentor_id) for r in res.results]
                metrics = compute_ir_metrics(ranked_ids, item["relevance"], k=5)
                for key in agg:
                    agg[key] += metrics[key]
            n = len(LABELLED_QUERIES)
            return {k: v / n for k, v in agg.items()}, total_ms / n

        bge_only_metrics, bge_only_ms = eval_mode(
            RankingWeights(1.0, 0.0, 0.0, 0.0)
        )
        hybrid_metrics, hybrid_ms = eval_mode(
            RankingWeights(0.65, 0.20, 0.10, 0.05)
        )
        old_metrics = evaluate_old_hash_baseline_from_git()

        print("=== ALMA Recommendation Evaluation (N=7 labelled queries, 10 mentors) ===")
        if old_metrics:
            print(
                f"Legacy Hash Projection (git HEAD):  P@5={old_metrics['precision@5']:.3f}  "
                f"R@5={old_metrics['recall@5']:.3f}  NDCG@5={old_metrics['ndcg@5']:.3f}  MRR={old_metrics['mrr']:.3f}"
            )
        else:
            print("Legacy Hash Projection (git HEAD): unavailable")

        print(
            f"BGE-small-en-v1.5 Semantic Only:    P@5={bge_only_metrics['precision@5']:.3f}  "
            f"R@5={bge_only_metrics['recall@5']:.3f}  NDCG@5={bge_only_metrics['ndcg@5']:.3f}  "
            f"MRR={bge_only_metrics['mrr']:.3f}  avg_latency={bge_only_ms:.2f}ms"
        )
        print(
            f"BGE Hybrid (65/20/10/5):            P@5={hybrid_metrics['precision@5']:.3f}  "
            f"R@5={hybrid_metrics['recall@5']:.3f}  NDCG@5={hybrid_metrics['ndcg@5']:.3f}  "
            f"MRR={hybrid_metrics['mrr']:.3f}  avg_latency={hybrid_ms:.2f}ms"
        )


if __name__ == "__main__":
    run_evaluation()
