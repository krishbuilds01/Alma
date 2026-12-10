"""Two-stage hybrid mentor recommendation engine using BGE embeddings and NumPy."""

from __future__ import annotations

import logging
import re
import time
from typing import Any, Mapping, Sequence

import numpy as np

from app.config import RankingWeights, Settings, get_settings
from app.database.db import MentorDatabase
from app.models.profile import (
    MentorSearchRequest,
    MentorSearchResponse,
    MentorSearchResultItem,
)
from app.services.embedding_service import EmbeddingService
from app.utils.query_parser import ParsedStudentQuery, parse_student_query
from app.utils.taxonomy import compute_skill_match, matches_industry_filter, normalize_skills

logger = logging.getLogger(__name__)

_WORD_RE = re.compile(r"[a-z0-9+#.]{2,}", re.IGNORECASE)
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "want", "learn",
    "become", "student", "year", "second", "first", "third", "final", "basic",
    "how", "prepare", "interested", "looking", "mentorship", "mentor", "career",
    "company", "based", "related", "experience", "using", "about",
}


def _tokenize_meaningful(text: str) -> set[str]:
    if not text:
        return set()
    return {
        tok.lower()
        for tok in _WORD_RE.findall(text)
        if tok.lower() not in _STOPWORDS
    }


def _compute_career_alignment(
    parsed: ParsedStudentQuery,
    mentor: Mapping[str, Any],
) -> tuple[float, list[str]]:
    """Compute career-goal alignment in [0.0, 1.0] from role, industry, and career fields."""
    mentor_career_text = " ".join(
        str(mentor.get(field) or "")
        for field in ("job_title", "company", "industry", "career_goals", "headline", "bio")
    ).strip()

    if not mentor_career_text:
        return 0.0, []

    goal_strings = list(parsed.career_goals)
    if not goal_strings and parsed.raw_query:
        goal_strings = [parsed.raw_query]
    if not goal_strings:
        return 0.0, []

    mentor_lower = mentor_career_text.lower()
    mentor_tokens = _tokenize_meaningful(mentor_career_text)
    if not mentor_tokens:
        return 0.0, []

    best_score = 0.0
    matched_phrases: list[str] = []

    for goal in goal_strings:
        goal_lower = goal.lower().strip()
        if not goal_lower:
            continue
        if goal_lower in mentor_lower:
            best_score = max(best_score, 1.0)
            matched_phrases.append(goal)
            continue

        goal_tokens = _tokenize_meaningful(goal_lower)
        if not goal_tokens:
            continue
        overlap = goal_tokens & mentor_tokens
        if overlap:
            ratio = len(overlap) / len(goal_tokens)
            # Boost when core role keywords ("backend", "frontend", "machine", "learning", "engineer") match
            if ratio > best_score:
                best_score = ratio
            if ratio >= 0.45 and goal not in matched_phrases:
                matched_phrases.append(goal)

    return float(min(1.0, best_score)), matched_phrases


_GENERIC_INTEREST_TOKENS = {
    "development",
    "engineering",
    "engineer",
    "systems",
    "design",
    "science",
    "preparation",
    "management",
    "software",
}


def _compute_interest_alignment(
    parsed: ParsedStudentQuery,
    mentor: Mapping[str, Any],
) -> tuple[float, list[str]]:
    """Compute interest/topic alignment in [0.0, 1.0] using normalized topics & interests."""
    student_interests = normalize_skills([*parsed.interests, *parsed.topics])
    mentor_interests = normalize_skills(
        [*(mentor.get("interests") or []), *(mentor.get("skills_can_teach") or [])]
    )

    if not student_interests or not mentor_interests:
        return 0.0, []

    mentor_set = set(mentor_interests)
    matched = [item for item in student_interests if item in mentor_set]
    if matched:
        score = min(1.0, len(matched) / len(student_interests))
        return float(score), matched

    # Token-level overlap only on specific domain tokens (excludes generic terms like "development"/"engineering")
    mentor_tokens = _tokenize_meaningful(" ".join(mentor_interests)) - _GENERIC_INTEREST_TOKENS
    matched_tokens_items: list[str] = []
    partial_hits = 0.0
    for item in student_interests:
        toks = _tokenize_meaningful(item) - _GENERIC_INTEREST_TOKENS
        if toks and (toks & mentor_tokens):
            partial_hits += len(toks & mentor_tokens) / len(toks)
            matched_tokens_items.append(item)

    score = min(1.0, partial_hits / len(student_interests))
    return float(score), matched_tokens_items


def _build_truthful_reasons(
    mentor: Mapping[str, Any],
    *,
    matched_skills: list[str],
    matched_interests: list[str],
    matched_career: list[str],
    similarity_score: float,
) -> list[str]:
    """Generate evidence-based explanation strings strictly from observed DB data and scores."""
    reasons: list[str] = []

    if matched_skills:
        listed = ", ".join(matched_skills[:4])
        reasons.append(f"Mentor offers skills matching your learning goals: {listed}")

    job_title = str(mentor.get("job_title") or "").strip()
    company = str(mentor.get("company") or "").strip()
    industry = str(mentor.get("industry") or "").strip()
    if matched_career or (job_title and job_title.lower() != "mentor"):
        if job_title and company and company.lower() != "independent":
            reasons.append(f"Relevant career experience as {job_title} at {company}")
        elif job_title:
            reasons.append(f"Relevant career experience as {job_title}")
        elif industry:
            reasons.append(f"Industry background in {industry}")

    if matched_interests:
        reasons.append(f"Shared technical interests in {', '.join(matched_interests[:3])}")

    if similarity_score >= 0.65 and len(reasons) < 3:
        reasons.append("Strong semantic alignment between your query and mentor profile")

    slots = int(mentor.get("mentee_slots") or 0)
    if slots > 0 and len(reasons) < 3:
        reasons.append(f"{slots} open mentee slot{'s' if slots != 1 else ''} available")

    if not reasons:
        reasons.append("Eligible verified mentor with open mentorship capacity")

    return reasons


class RecommendationService:
    """Two-stage recommendation engine: Stage A eligibility filtering + Stage B hybrid ranking."""

    def __init__(
        self,
        db: MentorDatabase,
        embedding_service: EmbeddingService,
        settings: Settings | None = None,
    ) -> None:
        self.db = db
        self.embedding_service = embedding_service
        self.settings = settings or get_settings()

    def search_mentors(self, request: MentorSearchRequest) -> MentorSearchResponse:
        t0 = time.perf_counter()

        filters = request.filters
        exclude_ids = list(request.exclude_mentor_ids)
        if request.student_id:
            exclude_ids.append(request.student_id)

        # 1. Parse student query (NL + structured fields)
        parsed = parse_student_query(
            request.query,
            current_skills=request.current_skills,
            desired_skills=request.desired_skills,
            career_goals=request.career_goals,
            interests=request.interests,
            target_role=request.target_role,
            target_industry=request.target_industry,
            department=request.student_department,
        )

        # 2. Stage A: Candidate Filtering in SQLite BEFORE similarity computation
        # Note: Department is applied ONLY when explicitly provided in request.filters.department.
        candidates = self.db.query_eligible_mentors(
            institution_id=filters.institution_id,
            department=filters.department,
            min_graduation_year=filters.min_graduation_year,
            max_graduation_year=filters.max_graduation_year,
            min_years_of_experience=filters.min_years_of_experience,
            exclude_ids=exclude_ids,
            candidate_external_ids=request.candidate_external_ids,
            embedding_service=self.embedding_service,
        )

        # Optional industry, skills, and interests hard filters when explicitly requested
        if filters.industry and filters.industry.strip().lower() != "all":
            candidates = [
                m
                for m in candidates
                if matches_industry_filter(str(m.get("industry") or ""), filters.industry)
            ]

        if filters.skills:
            req_filter_skills = set(normalize_skills(filters.skills))
            candidates = [
                m
                for m in candidates
                if req_filter_skills
                & set(
                    normalize_skills(
                        [*(m.get("skills") or []), *(m.get("skills_can_teach") or [])]
                    )
                )
            ]

        if filters.interests:
            req_filter_interests = set(normalize_skills(filters.interests))
            candidates = [
                m
                for m in candidates
                if req_filter_interests & set(normalize_skills(m.get("interests") or []))
            ]

        weights = (
            RankingWeights(
                semantic_relevance=request.weights.semantic_relevance,
                desired_skill_coverage=request.weights.desired_skill_coverage,
                career_goal_alignment=request.weights.career_goal_alignment,
                interest_alignment=request.weights.interest_alignment,
            ).normalized()
            if request.weights is not None
            else self.settings.default_weights.normalized()
        )

        if not candidates:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return MentorSearchResponse(
                results=[],
                total_results=0,
                eligible_candidates=0,
                query_analysis=parsed.to_dict(),
                weights_used={
                    "semantic_relevance": round(weights.semantic_relevance, 4),
                    "desired_skill_coverage": round(weights.desired_skill_coverage, 4),
                    "career_goal_alignment": round(weights.career_goal_alignment, 4),
                    "interest_alignment": round(weights.interest_alignment, 4),
                },
                timing_ms=elapsed_ms,
            )

        # 3. Stage B: Vectorized Cosine Similarity via NumPy (dot product of normalized float32 vectors)
        valid_candidates: list[dict[str, Any]] = []
        vectors: list[np.ndarray] = []
        for mentor in candidates:
            vec = mentor.get("embedding")
            if isinstance(vec, np.ndarray) and vec.shape == (self.embedding_service.dimension,):
                valid_candidates.append(mentor)
                vectors.append(vec)

        if not valid_candidates:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return MentorSearchResponse(
                results=[],
                total_results=0,
                eligible_candidates=0,
                query_analysis=parsed.to_dict(),
                weights_used={
                    "semantic_relevance": round(weights.semantic_relevance, 4),
                    "desired_skill_coverage": round(weights.desired_skill_coverage, 4),
                    "career_goal_alignment": round(weights.career_goal_alignment, 4),
                    "interest_alignment": round(weights.interest_alignment, 4),
                },
                timing_ms=elapsed_ms,
            )

        if parsed.embedding_text:
            query_vec = self.embedding_service.embed_query(parsed.embedding_text)
            matrix = np.vstack(vectors).astype(np.float32, copy=False)  # shape (N, 384)
            # Raw cosine similarity in [-1.0, 1.0]; negative similarities are preserved as negative
            raw_similarities = np.clip(matrix @ query_vec, -1.0, 1.0)
        else:
            raw_similarities = np.zeros(len(valid_candidates), dtype=np.float32)

        desired_target_skills = (
            parsed.desired_skills
            or normalize_skills(parsed.interests)
            or parsed.known_skills
        )

        # 4. Hybrid Ranking Signals
        scored_rows: list[tuple[float, int, MentorSearchResultItem]] = []
        for idx, mentor in enumerate(valid_candidates):
            sim_score = float(raw_similarities[idx])
            mentor_all_skills = [
                *(mentor.get("skills") or []),
                *(mentor.get("skills_can_teach") or []),
            ]
            skill_score, matched_skills = compute_skill_match(
                desired_target_skills, mentor_all_skills
            )
            career_score, matched_career = _compute_career_alignment(parsed, mentor)
            interest_score, matched_interests = _compute_interest_alignment(parsed, mentor)

            final_score = (
                weights.semantic_relevance * sim_score
                + weights.desired_skill_coverage * skill_score
                + weights.career_goal_alignment * career_score
                + weights.interest_alignment * interest_score
            )

            reasons = _build_truthful_reasons(
                mentor,
                matched_skills=matched_skills,
                matched_interests=matched_interests,
                matched_career=matched_career,
                similarity_score=sim_score,
            )

            item = MentorSearchResultItem(
                mentor_id=int(mentor["id"]),
                external_id=mentor.get("external_id"),
                name=str(mentor.get("name") or "Alumni Mentor"),
                company=str(mentor.get("company") or ""),
                job_title=str(mentor.get("job_title") or ""),
                industry=str(mentor.get("industry") or ""),
                department=str(mentor.get("department") or ""),
                graduation_year=mentor.get("graduation_year"),
                years_of_experience=float(mentor.get("years_of_experience") or 0.0),
                mentee_slots=int(mentor.get("mentee_slots") or 0),
                max_mentees=int(mentor.get("max_mentees") or 5),
                active_mentees=int(mentor.get("active_mentees") or 0),
                similarity_score=round(sim_score, 6),
                skill_match_score=round(skill_score, 6),
                career_alignment_score=round(career_score, 6),
                interest_alignment_score=round(interest_score, 6),
                final_score=round(float(final_score), 6),
                matched_skills=matched_skills,
                matched_interests=matched_interests,
                recommendation_reasons=reasons,
            )
            scored_rows.append((float(final_score), int(mentor.get("mentee_slots") or 0), item))

        # Fast top-K selection using NumPy argpartition when pool > top_k
        top_k = min(request.top_k, self.settings.max_top_k, len(scored_rows))
        scores_arr = np.array([row[0] for row in scored_rows], dtype=np.float64)
        if len(scored_rows) > top_k:
            candidate_indices = np.argpartition(scores_arr, -top_k)[-top_k:]
            top_rows = [scored_rows[i] for i in candidate_indices]
        else:
            top_rows = scored_rows

        top_rows.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)
        results = [row[2] for row in top_rows[:top_k]]

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return MentorSearchResponse(
            results=results,
            total_results=len(results),
            eligible_candidates=len(valid_candidates),
            query_analysis=parsed.to_dict(),
            weights_used={
                "semantic_relevance": round(weights.semantic_relevance, 4),
                "desired_skill_coverage": round(weights.desired_skill_coverage, 4),
                "career_goal_alignment": round(weights.career_goal_alignment, 4),
                "interest_alignment": round(weights.interest_alignment, 4),
            },
            timing_ms=elapsed_ms,
        )
