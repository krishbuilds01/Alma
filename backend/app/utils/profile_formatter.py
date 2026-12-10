"""Structured, extensible mentor profile formatter for semantic embeddings."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any, Callable, Mapping

_PLACEHOLDER_VALUES = {
    "",
    "n/a",
    "na",
    "none",
    "null",
    "undefined",
    "-",
    "unknown",
    "independent",
}


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    text = " ".join(str(value).strip().split())
    if text.lower() in _PLACEHOLDER_VALUES:
        return ""
    return text


def _clean_list(values: Any) -> list[str]:
    if not values:
        return []
    if isinstance(values, str):
        items = [part.strip() for part in values.split(",")]
    elif isinstance(values, (list, tuple, set)):
        items = []
        for entry in values:
            if isinstance(entry, Mapping):
                name = entry.get("name") or entry.get("title")
                if name:
                    items.append(str(name))
            elif entry is not None:
                items.append(str(entry))
    else:
        return []

    seen: set[str] = set()
    cleaned: list[str] = []
    for item in items:
        norm = " ".join(item.strip().split())
        if not norm or norm.lower() in _PLACEHOLDER_VALUES:
            continue
        key = norm.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(norm)
    return cleaned


@dataclass(frozen=True)
class ProfileSectionSpec:
    """Declarative field specification so future profile fields can be added cleanly."""

    heading: str
    extractor: Callable[[Mapping[str, Any]], str]


def _extract_skills(profile: Mapping[str, Any]) -> str:
    skills = _clean_list(profile.get("skills"))
    can_teach = _clean_list(profile.get("skills_can_teach") or profile.get("skillsCanTeach"))
    expertise = _clean_list(profile.get("expertise_tags") or profile.get("expertiseTags"))
    merged = _clean_list([*skills, *can_teach, *expertise])
    return ", ".join(merged) + "." if merged else ""


def _extract_interests(profile: Mapping[str, Any]) -> str:
    interests = _clean_list(profile.get("interests"))
    topics = _clean_list(profile.get("topics_can_mentor") or profile.get("topicsCanMentor"))
    areas = _clean_list(profile.get("mentorship_areas") or profile.get("mentorshipAreas"))
    merged = _clean_list([*interests, *topics, *areas])
    return ", ".join(merged) + "." if merged else ""


def _extract_career(profile: Mapping[str, Any]) -> str:
    parts: list[str] = []
    job_title = _clean_text(profile.get("job_title") or profile.get("jobTitle"))
    company = _clean_text(profile.get("company"))
    industry = _clean_text(profile.get("industry"))
    career_goals = _clean_text(profile.get("career_goals") or profile.get("careerGoals"))
    headline = _clean_text(profile.get("headline"))
    bio = _clean_text(profile.get("bio"))
    mentoring_exp = _clean_text(
        profile.get("mentoring_experience") or profile.get("mentoringExperience")
    )

    role_line_parts = []
    if job_title and job_title.lower() != "mentor":
        role_line_parts.append(job_title)
    if company:
        role_line_parts.append(f"at {company}" if role_line_parts else company)
    if industry:
        role_line_parts.append(f"in {industry}" if role_line_parts else industry)
    if role_line_parts:
        parts.append(" ".join(role_line_parts))

    if career_goals:
        parts.append(career_goals)
    if headline and headline.lower() not in {p.lower() for p in parts}:
        parts.append(headline)
    if bio and bio.lower() not in {p.lower() for p in parts}:
        parts.append(bio)
    if mentoring_exp:
        parts.append(mentoring_exp)

    if not parts:
        return ""
    joined = ". ".join(p.rstrip(".") for p in parts)
    return f"{joined}."


def _extract_department(profile: Mapping[str, Any]) -> str:
    dept = _clean_text(profile.get("department"))
    return f"{dept}." if dept else ""


def _extract_graduation_year(profile: Mapping[str, Any]) -> str:
    raw = profile.get("graduation_year")
    if raw is None:
        raw = profile.get("graduationYear")
    if raw is None or raw == "":
        return ""
    try:
        year = int(raw)
        if 1950 <= year <= 2100:
            return f"{year}."
    except (TypeError, ValueError):
        return ""
    return ""


def _extract_experience_years(profile: Mapping[str, Any]) -> str:
    raw = profile.get("years_of_experience")
    if raw is None:
        raw = profile.get("yearsOfExperience")
    if raw is None or raw == "":
        return ""
    try:
        years = float(raw)
        if years > 0:
            formatted = int(years) if years.is_integer() else round(years, 1)
            return f"{formatted} years."
    except (TypeError, ValueError):
        return ""
    return ""


# NOTE: Intentionally excludes `name`, `email`, `phone`, and physical address
# to protect privacy (Invariant 2) and prevent names from biasing semantic similarity.
DEFAULT_PROFILE_SECTIONS: tuple[ProfileSectionSpec, ...] = (
    ProfileSectionSpec("Mentor skills", _extract_skills),
    ProfileSectionSpec("Interests", _extract_interests),
    ProfileSectionSpec("Career experience and goals", _extract_career),
    ProfileSectionSpec("Department", _extract_department),
    ProfileSectionSpec("Graduation year", _extract_graduation_year),
    ProfileSectionSpec("Years of experience", _extract_experience_years),
)


def format_mentor_profile(
    profile: Mapping[str, Any],
    sections: tuple[ProfileSectionSpec, ...] = DEFAULT_PROFILE_SECTIONS,
) -> str:
    """Format mentor profile fields into a clean, consistent structured document.

    Only non-empty fields with meaningful values are included. Mentor names and
    personal contact details are never included in the semantic representation.
    """
    rendered_blocks: list[str] = []
    for spec in sections:
        content = spec.extractor(profile).strip()
        if content:
            rendered_blocks.append(f"{spec.heading}:\n{content}")

    return "\n\n".join(rendered_blocks).strip()


def compute_profile_text_hash(formatted_text: str, model_identity: str = "") -> str:
    """Compute a stable SHA-256 hash for change detection on formatted profile text."""
    payload = f"{model_identity}::{formatted_text}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()
