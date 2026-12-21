from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _clamp(value, lo, hi):
    try:
        return max(lo, min(hi, type(lo)(value)))
    except (TypeError, ValueError):
        return lo


def _clean_list(value, cap=200):
    if not isinstance(value, list):
        return []
    return [str(v)[:200] for v in value[:cap] if v is not None]


def _clean_str(value, cap):
    return str(value)[:cap] if value is not None else ""


class MentorProfileInput(BaseModel):
    # No contact fields (email/phone/address) by design.
    # Bad values are clamped, not rejected: one bad profile must not 422 the batch.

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
    def clamp(cls, data):
        if not isinstance(data, dict):
            return data
        d = dict(data)
        for f in ("skills", "skills_can_teach", "interests"):
            d[f] = _clean_list(d.get(f))
        for f, cap in (("name",160),("institution_id",128),("career_goals",4000),("company",200),
                       ("job_title",200),("industry",200),("headline",500),("bio",4000),("department",200)):
            if d.get(f) is not None:
                d[f] = _clean_str(d[f], cap)
        if not d.get("name"):
            d["name"] = "Alumni Mentor"
        if not d.get("institution_id"):
            d["institution_id"] = "INST-001"
        year = d.get("graduation_year")
        try:
            year = int(year) if year is not None else None
        except (TypeError, ValueError):
            year = None
        d["graduation_year"] = year if year is not None and 1950 <= year <= 2100 else None
        d["years_of_experience"] = _clamp(d.get("years_of_experience") or 0, 0.0, 80.0)
        d["max_mentees"] = _clamp(d.get("max_mentees") or 5, 1, 100)
        d["active_mentees"] = _clamp(d.get("active_mentees") or 0, 0, 100)
        d["pending_reservations"] = _clamp(d.get("pending_reservations") or 0, 0, 100)
        if d.get("mentee_slots") is not None:
            d["mentee_slots"] = _clamp(d["mentee_slots"], 0, 100)
        rating = d.get("average_rating")
        d["average_rating"] = _clamp(rating, 0.0, 5.0) if rating is not None else None
        d["review_count"] = max(0, _clamp(d.get("review_count") or 0, 0, 10**9))
        if d.get("availability") not in ("open", "waitlist", "stopped"):
            d["availability"] = "open"
        if not isinstance(d.get("availability_schedule"), list):
            d["availability_schedule"] = []
        if not isinstance(d.get("reliability_stats"), dict):
            d["reliability_stats"] = {}
        return d


class MentorSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mentors: list[MentorProfileInput] = Field(..., min_length=1, max_length=5000)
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

    @model_validator(mode="before")
    @classmethod
    def clamp(cls, data):
        if not isinstance(data, dict):
            return data
        d = dict(data)
        for f in ("skills", "interests"):
            d[f] = _clean_list(d.get(f))
        for f in ("min_graduation_year", "max_graduation_year"):
            if d.get(f) is not None:
                d[f] = _clamp(d[f], 1950, 2100)
        if d.get("min_years_of_experience") is not None:
            d["min_years_of_experience"] = _clamp(d["min_years_of_experience"], 0.0, 80.0)
        for f, cap in (("institution_id",128),("department",200),("industry",200)):
            if d.get(f) is not None:
                d[f] = _clean_str(d[f], cap) or None
        return d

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

    @model_validator(mode="before")
    @classmethod
    def clamp(cls, data):
        if not isinstance(data, dict):
            return data
        d = dict(data)
        d["query"] = _clean_str(d.get("query"), 4000)
        d["top_k"] = _clamp(d.get("top_k") or 10, 1, 500)
        for f in ("current_skills", "desired_skills", "interests"):
            d[f] = _clean_list(d.get(f))
        for f in ("exclude_mentor_ids", "candidate_external_ids"):
            if isinstance(d.get(f), list):
                d[f] = [str(v)[:128] for v in d[f][:20000] if v is not None]
        for f in ("target_role", "target_industry", "student_department"):
            if d.get(f) is not None:
                d[f] = _clean_str(d[f], 200) or None
        if isinstance(d.get("career_goals"), list):
            d["career_goals"] = _clean_list(d["career_goals"], cap=50)
        elif d.get("career_goals") is not None:
            d["career_goals"] = _clean_str(d["career_goals"], 4000)
        return d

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
