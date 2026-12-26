"""Strict Pydantic request and response models for semantic search and mentor syncing."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _clamp(value: Any, lo: float, hi: float) -> float:
    try:
        return max(lo, min(hi, type(lo)(value)))
    except (TypeError, ValueError):
        return lo


def _clean_list(value: Any, cap: int = 200) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(v)[:200] for v in value[:cap] if v is not None]


def _clean_str(value: Any, cap: int) -> str:
    return str(value)[:cap] if value is not None else ""


class AvailabilitySlot(BaseModel):
    model_config = ConfigDict(extra="ignore")

    day_of_week: int = Field(..., ge=0, le=6)
    start_time: str = Field(..., min_length=1, max_length=10)
    end_time: str = Field(..., min_length=1, max_length=10)


class MentorProfileInput(BaseModel):
    """Sanitized mentor profile payload used for SQLite sync and embedding generation.

    Note: Private contact fields (email, phone, physical address) are intentionally excluded.
    """

    model_config = ConfigDict(extra="ignore")

    external_id: str | None = Field(default=None, max_length=128)
    institution_id: str = Field(default="INST-001", min_length=1, max_length=128)
    name: str = Field(default="Alumni Mentor", min_length=1, max_length=160)
    skills: list[str] = Field(default_factory=list, max_length=200)
    skills_can_teach: list[str] = Field(default_factory=list, max_length=200)
    interests: list[str] = Field(default_factory=list, max_length=200)
    career_goals: str = Field(default="", max_length=4000)
    company: str = Field(default="", max_length=200)
    job_title: str = Field(default="", max_length=200)
    industry: str = Field(default="", max_length=200)
    headline: str = Field(default="", max_length=500)
    bio: str = Field(default="", max_length=4000)
    department: str = Field(default="", max_length=200)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    years_of_experience: float = Field(default=0.0, ge=0.0, le=80.0)
    mentee_slots: int | None = Field(default=None, ge=0, le=100)
    max_mentees: int = Field(default=5, ge=1, le=100)
    active_mentees: int = Field(default=0, ge=0, le=100)
    pending_reservations: int = Field(default=0, ge=0, le=100)
    is_active: bool = True
    is_verified: bool = True
    accepting_requests: bool = True
    availability: Literal["open", "waitlist", "stopped"] = "open"
    preferred_mentoring_style: str = "any"
    meeting_preference: str = "remote"
    availability_schedule: list[dict[str, Any]] = Field(default_factory=list)
    reliability_stats: dict[str, Any] = Field(default_factory=dict)
    average_rating: float | None = Field(default=None, ge=0.0, le=5.0)
    review_count: int = Field(default=0, ge=0)

    @model_validator(mode="before")
    @classmethod
    def clamp(cls, data: Any) -> Any:
        # One poison-pill profile must not 422 the whole sync batch: truncate/clamp.
        if not isinstance(data, dict):
            return data
        d = dict(data)
        for f in ("skills", "skills_can_teach", "interests"):
            d[f] = _clean_list(d.get(f))
        for f, cap in (
            ("external_id", 128), ("institution_id", 128), ("name", 160),
            ("career_goals", 4000), ("company", 200), ("job_title", 200),
            ("industry", 200), ("headline", 500), ("bio", 4000),
            ("department", 200), ("preferred_mentoring_style", 80),
            ("meeting_preference", 40),
        ):
            if d.get(f) is not None:
                d[f] = _clean_str(d[f], cap)
        if not d.get("name"):
            d["name"] = "Alumni Mentor"
        if not d.get("institution_id"):
            d["institution_id"] = "INST-001"
        try:
            year = int(d["graduation_year"]) if d.get("graduation_year") is not None else None
        except (TypeError, ValueError):
            year = None
        d["graduation_year"] = year if year is not None and 1950 <= year <= 2100 else None
        d["years_of_experience"] = _clamp(d.get("years_of_experience") or 0, 0.0, 80.0)
        d["max_mentees"] = int(_clamp(d.get("max_mentees") or 5, 1, 100))
        d["active_mentees"] = int(_clamp(d.get("active_mentees") or 0, 0, 100))
        d["pending_reservations"] = int(_clamp(d.get("pending_reservations") or 0, 0, 100))
        if d.get("mentee_slots") is not None:
            d["mentee_slots"] = int(_clamp(d["mentee_slots"], 0, 100))
        rating = d.get("average_rating")
        d["average_rating"] = _clamp(rating, 0.0, 5.0) if rating is not None else None
        d["review_count"] = int(_clamp(d.get("review_count") or 0, 0, 10**9))
        if d.get("availability") not in ("open", "waitlist", "stopped"):
            d["availability"] = "open"
        schedule = d.get("availability_schedule")
        d["availability_schedule"] = schedule[:50] if isinstance(schedule, list) else []
        if not isinstance(d.get("reliability_stats"), dict):
            d["reliability_stats"] = {}
        return d


class MentorSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mentors: list[MentorProfileInput] = Field(..., min_length=1, max_length=500)
    force_reembed: bool = False


class SearchFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")

    institution_id: str | None = Field(default=None, max_length=128)
    department: str | None = Field(default=None, max_length=200)
    industry: str | None = Field(default=None, max_length=200)
    min_graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    max_graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    min_years_of_experience: float | None = Field(default=None, ge=0.0, le=80.0)
    skills: list[str] = Field(default_factory=list, max_length=200)
    interests: list[str] = Field(default_factory=list, max_length=200)


class RankingWeightsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    semantic_relevance: float = Field(default=0.65, ge=0.0, le=1.0)
    desired_skill_coverage: float = Field(default=0.20, ge=0.0, le=1.0)
    career_goal_alignment: float = Field(default=0.10, ge=0.0, le=1.0)
    interest_alignment: float = Field(default=0.05, ge=0.0, le=1.0)


class MentorSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(default="", max_length=4000)
    top_k: int = Field(default=10, ge=1, le=500)
    filters: SearchFilters = Field(default_factory=SearchFilters)
    student_id: str | None = Field(default=None, max_length=128)
    exclude_mentor_ids: list[str] = Field(default_factory=list, max_length=20000)
    candidate_external_ids: list[str] | None = Field(default=None, max_length=20000)
    current_skills: list[str] = Field(default_factory=list, max_length=200)
    desired_skills: list[str] = Field(default_factory=list, max_length=200)
    career_goals: str | list[str] | None = None
    interests: list[str] = Field(default_factory=list, max_length=200)
    target_role: str | None = Field(default=None, max_length=200)
    target_industry: str | None = Field(default=None, max_length=200)
    student_department: str | None = Field(default=None, max_length=200)
    weights: RankingWeightsInput | None = None
    apply_diversity: bool = False

    @field_validator("query")
    @classmethod
    def sanitize_query(cls, value: str) -> str:
        return " ".join(value.replace("\x00", "").strip().split())


class MentorSearchResultItem(BaseModel):
    mentor_id: int
    external_id: str | None = None
    name: str
    company: str = ""
    job_title: str = ""
    industry: str = ""
    department: str = ""
    graduation_year: int | None = None
    years_of_experience: float = 0.0
    mentee_slots: int
    max_mentees: int
    active_mentees: int
    similarity_score: float
    skill_match_score: float
    career_alignment_score: float
    interest_alignment_score: float
    final_score: float
    matched_skills: list[str]
    matched_interests: list[str]
    recommendation_reasons: list[str]


class MentorSearchResponse(BaseModel):
    results: list[MentorSearchResultItem]
    total_results: int
    eligible_candidates: int
    query_analysis: dict[str, Any]
    weights_used: dict[str, float]
    timing_ms: float


class TextEmbedRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=8000)

    @field_validator("text")
    @classmethod
    def clean_text(cls, value: str) -> str:
        cleaned = " ".join(value.replace("\x00", "").strip().split())
        if not cleaned:
            raise ValueError("Text input must not be empty.")
        return cleaned


class EmbeddingVectorResponse(BaseModel):
    embedding: list[float]
    dimension: int
    dtype: str = "float32"
    model_name: str
    query_instruction_applied: bool
