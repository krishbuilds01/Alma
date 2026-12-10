"""Deterministic student search-query parser combining natural-language and structured signals."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Iterable

from app.utils.taxonomy import SYNONYM_MAP, normalize_skill, normalize_skills

_KNOWN_CLAUSE_RE = re.compile(
    r"(?:i\s+know|i\s+already\s+know|familiar\s+with|experienced\s+in|proficient\s+in|"
    r"my\s+skills\s+(?:are|include)|currently\s+know)\s+([^.;!\n]+)",
    re.IGNORECASE,
)

_DESIRED_CLAUSE_RE = re.compile(
    r"(?:want\s+to\s+learn|looking\s+to\s+learn|want\s+to\s+become|interested\s+in|"
    r"want\s+mentorship\s+(?:in|on|for)|looking\s+for|prepare\s+for|learn\s+about|"
    r"goal\s+is\s+to|focus\s+on)\s+([^.;!\n]+)",
    re.IGNORECASE,
)

_ROLE_GOAL_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bbackend\s+(?:dev(?:eloper)?|engineer(?:ing)?|development)\b", re.I), "Backend Software Engineer"),
    (re.compile(r"\bfrontend\s+(?:dev(?:eloper)?|engineer(?:ing)?|development)\b", re.I), "Frontend Engineer"),
    (re.compile(r"\bfull[\s-]?stack\s+(?:dev(?:eloper)?|engineer(?:ing)?)\b", re.I), "Full-Stack Software Engineer"),
    (re.compile(r"\b(?:machine\s+learning|ml)\s+engineer\b", re.I), "Machine Learning Engineer"),
    (re.compile(r"\b(?:ai|artificial\s+intelligence)\s+engineer\b", re.I), "AI Engineer"),
    (re.compile(r"\bdata\s+scientist\b", re.I), "Data Scientist"),
    (re.compile(r"\bdata\s+engineer\b", re.I), "Data Engineer"),
    (re.compile(r"\bdistributed\s+systems?\b", re.I), "Distributed Systems"),
    (re.compile(r"\bsystem\s+design\b", re.I), "System Design"),
    (re.compile(r"\bproduct[\s-]?based\s+compan(?:y|ies)\s+interviews?\b", re.I), "Product-Based Company Interviews"),
    (re.compile(r"\b(?:technical\s+)?interviews?\b", re.I), "Technical Interview Preparation"),
    (re.compile(r"\bproduct\s+manager|product\s+management\b", re.I), "Product Management"),
    (re.compile(r"\b(?:ui/ux|product\s+design(?:er)?)\b", re.I), "UI/UX & Product Design"),
    (re.compile(r"\bcloud\s+(?:architect|engineer|infrastructure)\b", re.I), "Cloud Infrastructure"),
    (re.compile(r"\bcybersecurity|infosec|security\s+architect\b", re.I), "Cybersecurity"),
)

_INTEREST_PHRASES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bbackend\s+(?:development|engineering)\b", re.I), "Backend Development"),
    (re.compile(r"\bfrontend\s+(?:development|engineering)\b", re.I), "Frontend Development"),
    (re.compile(r"\bartificial\s+intelligence\b|\bai\b", re.I), "Artificial Intelligence"),
    (re.compile(r"\bmachine\s+learning\b|\bml\b", re.I), "Machine Learning"),
    (re.compile(r"\bdeep\s+learning\b", re.I), "Deep Learning"),
    (re.compile(r"\bsystem\s+design\b", re.I), "System Design"),
    (re.compile(r"\bdistributed\s+systems?\b", re.I), "Distributed Systems"),
    (re.compile(r"\bdatabases?|database\s+engineering|sql|postgresql\b", re.I), "Database Engineering"),
    (re.compile(r"\bui/ux|design\s+systems?\b", re.I), "UI/UX & Design Systems"),
    (re.compile(r"\bresearch\b", re.I), "Research"),
    (re.compile(r"\bproduct\s+development\b", re.I), "Product Development"),
)

# Precompile canonical term regexes sorted longest-first to avoid partial shadowing (e.g. "c++" before "c")
_SORTED_TERMS: list[tuple[re.Pattern[str], str]] = []
for _raw_term, _canonical in sorted(SYNONYM_MAP.items(), key=lambda item: len(item[0]), reverse=True):
    # Skip single-letter "c" unless standalone word not attached to "+" or "#"
    if _raw_term == "c":
        _pattern = re.compile(r"(?<![a-z0-9+#])c(?![a-z0-9+#])", re.IGNORECASE)
    else:
        _pattern = re.compile(
            r"(?<![a-z0-9])" + re.escape(_raw_term) + r"(?![a-z0-9])",
            re.IGNORECASE,
        )
    _SORTED_TERMS.append((_pattern, _canonical))


def _extract_skills_from_text(text: str) -> list[str]:
    if not text:
        return []
    found: list[str] = []
    seen: set[str] = set()
    for pattern, canonical in _SORTED_TERMS:
        if pattern.search(text) and canonical not in seen:
            seen.add(canonical)
            found.append(canonical)
    return found


@dataclass(frozen=True)
class ParsedStudentQuery:
    """Structured extraction from a student's natural-language query and optional fields."""

    raw_query: str
    embedding_text: str
    known_skills: list[str] = field(default_factory=list)
    desired_skills: list[str] = field(default_factory=list)
    career_goals: list[str] = field(default_factory=list)
    interests: list[str] = field(default_factory=list)
    topics: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, object]:
        return {
            "raw_query": self.raw_query,
            "known_skills": self.known_skills,
            "desired_skills": self.desired_skills,
            "career_goals": self.career_goals,
            "interests": self.interests,
            "topics": self.topics,
        }


def parse_student_query(
    query: str = "",
    *,
    current_skills: Iterable[str] | None = None,
    desired_skills: Iterable[str] | None = None,
    career_goals: str | Iterable[str] | None = None,
    interests: Iterable[str] | None = None,
    target_role: str | None = None,
    target_industry: str | None = None,
    department: str | None = None,
) -> ParsedStudentQuery:
    """Identify known skills, desired skills, career goals, and interests from NL + structured input."""
    raw_query = " ".join((query or "").strip().split())

    known_detected: list[str] = []
    for match in _KNOWN_CLAUSE_RE.finditer(raw_query):
        clause = match.group(1)
        # Stop before "and i want" / "but want" if chained
        clause = re.split(r"\b(?:and\s+i\s+want|but\s+i\s+want|and\s+want\s+to)\b", clause, flags=re.I)[0]
        known_detected.extend(_extract_skills_from_text(clause))

    desired_detected: list[str] = []
    for match in _DESIRED_CLAUSE_RE.finditer(raw_query):
        clause = match.group(1)
        desired_detected.extend(_extract_skills_from_text(clause))

    all_detected = _extract_skills_from_text(raw_query)
    known_set = set(normalize_skills(known_detected))

    # Any skill in the query that wasn't strictly declared as already known contributes to desired_skills
    inferred_desired = [s for s in desired_detected]
    for skill in all_detected:
        if skill not in known_set and skill not in inferred_desired:
            inferred_desired.append(skill)

    # Merge explicit structured fields
    merged_known = normalize_skills([*(current_skills or []), *known_detected])
    merged_desired = normalize_skills([*(desired_skills or []), *inferred_desired])

    # Career goals & role extraction
    goals_list: list[str] = []
    if target_role and target_role.strip():
        goals_list.append(target_role.strip())
    if target_industry and target_industry.strip():
        goals_list.append(target_industry.strip())
    if isinstance(career_goals, str) and career_goals.strip():
        goals_list.append(career_goals.strip())
    elif career_goals and not isinstance(career_goals, str):
        for g in career_goals:
            if g and str(g).strip():
                goals_list.append(str(g).strip())

    for pattern, label in _ROLE_GOAL_PATTERNS:
        if pattern.search(raw_query) and label not in goals_list:
            goals_list.append(label)

    # Interest extraction
    interest_list: list[str] = []
    for item in interests or []:
        cleaned = str(item).strip()
        if cleaned and cleaned not in interest_list:
            interest_list.append(cleaned)
    for pattern, label in _INTEREST_PHRASES:
        if pattern.search(raw_query) and label not in interest_list:
            interest_list.append(label)

    # Topics combine explicit interests, goals, and desired skills
    topics_seen: set[str] = set()
    topics: list[str] = []
    for candidate in [*interest_list, *goals_list, *merged_desired]:
        norm = normalize_skill(candidate) if candidate.lower() in SYNONYM_MAP else candidate.strip()
        if norm and norm.lower() not in topics_seen:
            topics_seen.add(norm.lower())
            topics.append(norm)

    # Build complete embedding input text combining natural-language query & structured context
    embedding_parts: list[str] = []
    if raw_query:
        embedding_parts.append(raw_query)
    if target_role and target_role.strip() and target_role.strip().lower() not in raw_query.lower():
        embedding_parts.append(f"Target role: {target_role.strip()}.")
    if target_industry and target_industry.strip() and target_industry.strip().lower() not in raw_query.lower():
        embedding_parts.append(f"Target industry: {target_industry.strip()}.")
    if isinstance(career_goals, str) and career_goals.strip() and career_goals.strip().lower() not in raw_query.lower():
        embedding_parts.append(f"Career goals: {career_goals.strip()}.")
    if desired_skills:
        ds = normalize_skills(desired_skills)
        missing_ds = [s for s in ds if s.lower() not in raw_query.lower()]
        if missing_ds:
            embedding_parts.append(f"Skills to learn: {', '.join(missing_ds)}.")
    if interests:
        missing_int = [i.strip() for i in interests if i and i.strip().lower() not in raw_query.lower()]
        if missing_int:
            embedding_parts.append(f"Interests: {', '.join(missing_int)}.")
    if department and department.strip() and department.strip().lower() not in raw_query.lower():
        embedding_parts.append(f"Department: {department.strip()}.")

    embedding_text = " ".join(embedding_parts).strip()

    return ParsedStudentQuery(
        raw_query=raw_query,
        embedding_text=embedding_text,
        known_skills=merged_known,
        desired_skills=merged_desired,
        career_goals=goals_list,
        interests=interest_list,
        topics=topics,
    )
