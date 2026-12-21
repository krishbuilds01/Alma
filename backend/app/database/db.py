"""SQLite3 persistence layer for mentor profiles and 384-d float32 BGE embeddings."""

from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator, Mapping, Sequence

import numpy as np

from app.services.embedding_service import (
    EMBEDDING_DIMENSION,
    EmbeddingService,
    normalize_embedding,
)
from app.utils.profile_formatter import compute_profile_text_hash, format_mentor_profile

logger = logging.getLogger(__name__)

_EXPECTED_BLOB_BYTES = EMBEDDING_DIMENSION * 4  # 384 * float32 (4 bytes) = 1536 bytes

# Columns added via backward-compatible schema migration if absent on existing SQLite tables
_MIGRATION_COLUMNS: tuple[tuple[str, str], ...] = (
    ("external_id", "TEXT"),
    ("institution_id", "TEXT NOT NULL DEFAULT 'INST-001'"),
    ("role", "TEXT NOT NULL DEFAULT 'mentor'"),
    ("name", "TEXT NOT NULL DEFAULT 'Alumni Mentor'"),
    ("skills", "TEXT NOT NULL DEFAULT '[]'"),
    ("skills_can_teach", "TEXT NOT NULL DEFAULT '[]'"),
    ("interests", "TEXT NOT NULL DEFAULT '[]'"),
    ("career_goals", "TEXT NOT NULL DEFAULT ''"),
    ("company", "TEXT NOT NULL DEFAULT ''"),
    ("job_title", "TEXT NOT NULL DEFAULT ''"),
    ("industry", "TEXT NOT NULL DEFAULT ''"),
    ("headline", "TEXT NOT NULL DEFAULT ''"),
    ("bio", "TEXT NOT NULL DEFAULT ''"),
    ("department", "TEXT NOT NULL DEFAULT ''"),
    ("graduation_year", "INTEGER"),
    ("years_of_experience", "REAL NOT NULL DEFAULT 0.0"),
    ("mentee_slots", "INTEGER NOT NULL DEFAULT 0"),
    ("max_mentees", "INTEGER NOT NULL DEFAULT 5"),
    ("active_mentees", "INTEGER NOT NULL DEFAULT 0"),
    ("pending_reservations", "INTEGER NOT NULL DEFAULT 0"),
    ("is_active", "INTEGER NOT NULL DEFAULT 1"),
    ("is_verified", "INTEGER NOT NULL DEFAULT 1"),
    ("accepting_requests", "INTEGER NOT NULL DEFAULT 1"),
    ("availability", "TEXT NOT NULL DEFAULT 'open'"),
    ("preferred_mentoring_style", "TEXT DEFAULT 'any'"),
    ("meeting_preference", "TEXT DEFAULT 'remote'"),
    ("availability_schedule", "TEXT NOT NULL DEFAULT '[]'"),
    ("reliability_stats", "TEXT NOT NULL DEFAULT '{}'"),
    ("average_rating", "REAL"),
    ("review_count", "INTEGER DEFAULT 0"),
    ("embedding", "BLOB"),
    ("embedding_model", "TEXT"),
    ("embedding_dimension", "INTEGER"),
    ("embedding_updated_at", "TEXT"),
    ("profile_text_hash", "TEXT"),
    ("created_at", "TEXT"),
    ("updated_at", "TEXT"),
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _pick_value(mapping: Mapping[str, Any], *keys: str, default: Any = None) -> Any:
    """Return the first key present with a non-None value (preserving falsy 0 / False)."""
    for key in keys:
        if key in mapping and mapping[key] is not None:
            return mapping[key]
    return default


def _json_loads_list(raw: Any) -> list[Any]:
    if raw is None or raw == "":
        return []
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return []
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, list):
                return parsed
        except json.JSONDecodeError:
            # Support legacy comma-separated text fields in existing SQLite rows
            return [item.strip() for item in stripped.split(",") if item.strip()]
    return []


def _json_loads_dict(raw: Any) -> dict[str, Any]:
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return {}
    return {}


def serialize_embedding(vector: np.ndarray | Sequence[float]) -> bytes:
    """Validate, L2-normalize, and pack a 384-d float32 embedding as raw binary BLOB bytes."""
    normalized = normalize_embedding(vector)
    return normalized.astype(np.float32, copy=False).tobytes()


def deserialize_embedding(blob: Any) -> np.ndarray | None:
    """Decode a stored float32 BLOB back into a validated 384-d float32 NumPy array."""
    if not isinstance(blob, (bytes, bytearray, memoryview)):
        return None
    raw_bytes = bytes(blob)
    if len(raw_bytes) != _EXPECTED_BLOB_BYTES:
        return None
    arr = np.frombuffer(raw_bytes, dtype=np.float32).copy()
    try:
        return normalize_embedding(arr)
    except ValueError:
        return None


class MentorDatabase:
    """Thread-safe SQLite3 repository for mentor profiles and persistent BGE embeddings."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.last_migration_info = self.ensure_schema()

    @contextmanager
    def connection(self, immediate: bool = False) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            conn.execute("PRAGMA busy_timeout=5000;")
            if immediate:
                conn.execute("BEGIN IMMEDIATE;")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def ensure_schema(self) -> dict[str, Any]:
        """Create or backward-compatibly migrate the `profiles` table without data loss."""
        added_columns: list[str] = []
        with self.connection() as conn:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS profiles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    external_id TEXT UNIQUE,
                    institution_id TEXT NOT NULL DEFAULT 'INST-001',
                    role TEXT NOT NULL DEFAULT 'mentor',
                    name TEXT NOT NULL DEFAULT 'Alumni Mentor',
                    skills TEXT NOT NULL DEFAULT '[]',
                    skills_can_teach TEXT NOT NULL DEFAULT '[]',
                    interests TEXT NOT NULL DEFAULT '[]',
                    career_goals TEXT NOT NULL DEFAULT '',
                    company TEXT NOT NULL DEFAULT '',
                    job_title TEXT NOT NULL DEFAULT '',
                    industry TEXT NOT NULL DEFAULT '',
                    headline TEXT NOT NULL DEFAULT '',
                    bio TEXT NOT NULL DEFAULT '',
                    department TEXT NOT NULL DEFAULT '',
                    graduation_year INTEGER,
                    years_of_experience REAL NOT NULL DEFAULT 0.0,
                    mentee_slots INTEGER NOT NULL DEFAULT 0,
                    max_mentees INTEGER NOT NULL DEFAULT 5,
                    active_mentees INTEGER NOT NULL DEFAULT 0,
                    pending_reservations INTEGER NOT NULL DEFAULT 0,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    is_verified INTEGER NOT NULL DEFAULT 1,
                    accepting_requests INTEGER NOT NULL DEFAULT 1,
                    availability TEXT NOT NULL DEFAULT 'open',
                    preferred_mentoring_style TEXT DEFAULT 'any',
                    meeting_preference TEXT DEFAULT 'remote',
                    availability_schedule TEXT NOT NULL DEFAULT '[]',
                    reliability_stats TEXT NOT NULL DEFAULT '{}',
                    average_rating REAL,
                    review_count INTEGER DEFAULT 0,
                    embedding BLOB,
                    embedding_model TEXT,
                    embedding_dimension INTEGER,
                    embedding_updated_at TEXT,
                    profile_text_hash TEXT,
                    created_at TEXT,
                    updated_at TEXT
                );
                """
            )

            existing_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(profiles);").fetchall()
            }

            for col_name, col_def in _MIGRATION_COLUMNS:
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE profiles ADD COLUMN {col_name} {col_def};")
                    added_columns.append(col_name)

            # Ensure unique lookup index on external_id and composite eligibility index
            conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_external_id "
                "ON profiles(external_id) WHERE external_id IS NOT NULL;"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_profiles_eligibility "
                "ON profiles(role, is_active, is_verified, accepting_requests, institution_id);"
            )

        return {"added_columns": added_columns}

    def _row_to_profile(self, row: sqlite3.Row) -> dict[str, Any]:
        skills = _json_loads_list(row["skills"])
        skills_can_teach = _json_loads_list(row["skills_can_teach"])
        interests = _json_loads_list(row["interests"])
        schedule = _json_loads_list(row["availability_schedule"])
        reliability = _json_loads_dict(row["reliability_stats"])

        max_mentees = int(row["max_mentees"]) if row["max_mentees"] is not None else 5
        active_mentees = int(row["active_mentees"]) if row["active_mentees"] is not None else 0
        pending_res = int(row["pending_reservations"]) if row["pending_reservations"] is not None else 0
        raw_slots = row["mentee_slots"]
        computed_slots = max(0, max_mentees - active_mentees - pending_res)
        mentee_slots = int(raw_slots) if raw_slots is not None else computed_slots

        return {
            "id": int(row["id"]),
            "external_id": row["external_id"],
            "institution_id": row["institution_id"] or "INST-001",
            "role": row["role"] or "mentor",
            "name": row["name"] or "Alumni Mentor",
            "skills": skills,
            "skills_can_teach": skills_can_teach or skills,
            "interests": interests,
            "career_goals": row["career_goals"] or "",
            "company": row["company"] or "",
            "job_title": row["job_title"] or "",
            "industry": row["industry"] or "",
            "headline": row["headline"] or "",
            "bio": row["bio"] or "",
            "department": row["department"] or "",
            "graduation_year": row["graduation_year"],
            "years_of_experience": float(row["years_of_experience"] or 0.0),
            "mentee_slots": mentee_slots,
            "max_mentees": max_mentees,
            "active_mentees": active_mentees,
            "pending_reservations": pending_res,
            "is_active": bool(row["is_active"]),
            "is_verified": bool(row["is_verified"]),
            "accepting_requests": bool(row["accepting_requests"]),
            "availability": row["availability"] or "open",
            "preferred_mentoring_style": row["preferred_mentoring_style"] or "any",
            "meeting_preference": row["meeting_preference"] or "remote",
            "availability_schedule": schedule,
            "reliability_stats": reliability,
            "average_rating": row["average_rating"],
            "review_count": int(row["review_count"] or 0),
            "embedding": deserialize_embedding(row["embedding"]),
            "embedding_model": row["embedding_model"],
            "embedding_dimension": row["embedding_dimension"],
            "embedding_updated_at": row["embedding_updated_at"],
            "profile_text_hash": row["profile_text_hash"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def get_profile_by_id(self, mentor_id: int | str) -> dict[str, Any] | None:
        with self.connection() as conn:
            row = None
            if isinstance(mentor_id, int) or (isinstance(mentor_id, str) and mentor_id.isdigit()):
                row = conn.execute(
                    "SELECT * FROM profiles WHERE id = ?;", (int(mentor_id),)
                ).fetchone()
            if row is None:
                row = conn.execute(
                    "SELECT * FROM profiles WHERE external_id = ?;", (str(mentor_id),)
                ).fetchone()
            return self._row_to_profile(row) if row is not None else None

    def upsert_mentor_profile(
        self,
        profile: Mapping[str, Any],
        embedding_service: EmbeddingService,
        *,
        force_reembed: bool = False,
    ) -> dict[str, Any]:
        """Insert or update a mentor profile, regenerating its embedding ONLY when needed."""
        external_id = profile.get("external_id") or profile.get("mentor_id") or profile.get("mentorId")
        external_id_str = str(external_id).strip() if external_id is not None else None
        raw_id = profile.get("id")

        skills = [str(s).strip() for s in (profile.get("skills") or []) if str(s).strip()]
        skills_can_teach = [
            str(s).strip()
            for s in (profile.get("skills_can_teach") or profile.get("skillsCanTeach") or [])
            if str(s).strip()
        ]
        interests = [
            str(s).strip()
            for s in (
                profile.get("interests")
                or profile.get("topics_can_mentor")
                or profile.get("topicsCanMentor")
                or profile.get("expertise_tags")
                or profile.get("expertiseTags")
                or []
            )
            if str(s).strip()
        ]

        max_mentees = int(_pick_value(profile, "max_mentees", "maxMentees", default=5))
        active_mentees = int(_pick_value(profile, "active_mentees", "activeMentees", default=0))
        pending_res = int(_pick_value(profile, "pending_reservations", "pendingReservations", default=0))
        raw_slots = _pick_value(profile, "mentee_slots", "menteeSlots", default=None)
        if raw_slots is not None:
            mentee_slots = max(0, int(raw_slots))
        else:
            mentee_slots = max(0, max_mentees - active_mentees - pending_res)

        formatted_text = format_mentor_profile(
            {
                **profile,
                "skills": skills,
                "skills_can_teach": skills_can_teach,
                "interests": interests,
            }
        )
        text_hash = compute_profile_text_hash(formatted_text, embedding_service.model_name)

        now_iso = _utc_now_iso()

        # Phase 1: Short read-only check so ONNX inference never holds a SQLite transaction open
        with self.connection() as conn:
            existing: sqlite3.Row | None = None
            if raw_id is not None and str(raw_id).isdigit():
                existing = conn.execute(
                    "SELECT id, external_id, created_at, embedding, profile_text_hash, embedding_model, embedding_dimension FROM profiles WHERE id = ?;",
                    (int(raw_id),),
                ).fetchone()
            if existing is None and external_id_str:
                existing = conn.execute(
                    "SELECT id, external_id, created_at, embedding, profile_text_hash, embedding_model, embedding_dimension FROM profiles WHERE external_id = ?;",
                    (external_id_str,),
                ).fetchone()

        existing_blob = existing["embedding"] if existing is not None else None
        existing_vec = deserialize_embedding(existing_blob)
        needs_embedding = (
            force_reembed
            or existing is None
            or existing_vec is None
            or existing["profile_text_hash"] != text_hash
            or existing["embedding_model"] != embedding_service.model_name
            or existing["embedding_dimension"] != embedding_service.dimension
        )

        # Phase 2: CPU-bound ONNX inference outside any DB lock
        if needs_embedding:
            if formatted_text:
                vec = embedding_service.embed_document(formatted_text)
                embedding_blob: bytes | None = serialize_embedding(vec)
                emb_model = embedding_service.model_name
                emb_dim = embedding_service.dimension
                emb_updated_at = now_iso
            else:
                embedding_blob = None
                emb_model = None
                emb_dim = None
                emb_updated_at = None
        else:
            embedding_blob = bytes(existing_blob)
            emb_model = existing["embedding_model"]
            emb_dim = existing["embedding_dimension"]
            emb_updated_at = None

        # Phase 3: Short write transaction using BEGIN IMMEDIATE
        with self.connection(immediate=True) as conn:
            write_existing: sqlite3.Row | None = None
            if raw_id is not None and str(raw_id).isdigit():
                write_existing = conn.execute(
                    "SELECT id, created_at, embedding_updated_at FROM profiles WHERE id = ?;",
                    (int(raw_id),),
                ).fetchone()
            if write_existing is None and external_id_str:
                write_existing = conn.execute(
                    "SELECT id, created_at, embedding_updated_at FROM profiles WHERE external_id = ?;",
                    (external_id_str,),
                ).fetchone()

            resolved_emb_updated_at = (
                emb_updated_at
                if needs_embedding
                else (write_existing["embedding_updated_at"] if write_existing is not None else None)
            )

            params = {
                "external_id": external_id_str,
                "institution_id": str(profile.get("institution_id") or profile.get("institutionId") or "INST-001"),
                "role": str(profile.get("role") or "mentor"),
                "name": str(profile.get("name") or "Alumni Mentor"),
                "skills": _json_dumps(skills),
                "skills_can_teach": _json_dumps(skills_can_teach),
                "interests": _json_dumps(interests),
                "career_goals": str(profile.get("career_goals") or profile.get("careerGoals") or ""),
                "company": str(profile.get("company") or ""),
                "job_title": str(profile.get("job_title") or profile.get("jobTitle") or ""),
                "industry": str(profile.get("industry") or ""),
                "headline": str(profile.get("headline") or ""),
                "bio": str(profile.get("bio") or ""),
                "department": str(profile.get("department") or ""),
                "graduation_year": profile.get("graduation_year") if profile.get("graduation_year") is not None else profile.get("graduationYear"),
                "years_of_experience": float(
                    _pick_value(profile, "years_of_experience", "yearsOfExperience", default=0.0)
                ),
                "mentee_slots": mentee_slots,
                "max_mentees": max_mentees,
                "active_mentees": active_mentees,
                "pending_reservations": pending_res,
                "is_active": 1 if profile.get("is_active", True) and not profile.get("is_deleted", False) else 0,
                "is_verified": 1 if profile.get("is_verified", profile.get("isVerified", True)) else 0,
                "accepting_requests": 1 if profile.get("accepting_requests", profile.get("acceptingRequests", True)) else 0,
                "availability": str(profile.get("availability") or "open"),
                "preferred_mentoring_style": str(profile.get("preferred_mentoring_style") or profile.get("preferredMentoringStyle") or "any"),
                "meeting_preference": str(profile.get("meeting_preference") or profile.get("meetingPreference") or "remote"),
                "availability_schedule": _json_dumps(profile.get("availability_schedule") or profile.get("availabilitySchedule") or []),
                "reliability_stats": _json_dumps(profile.get("reliability_stats") or profile.get("reliabilityStats") or {}),
                "average_rating": _pick_value(profile, "average_rating", "averageRating", default=None),
                "review_count": int(_pick_value(profile, "review_count", "reviewCount", default=0)),
                "embedding": embedding_blob,
                "embedding_model": emb_model,
                "embedding_dimension": emb_dim,
                "embedding_updated_at": resolved_emb_updated_at,
                "profile_text_hash": text_hash,
                "created_at": write_existing["created_at"] if write_existing is not None and write_existing["created_at"] else now_iso,
                "updated_at": now_iso,
            }

            if write_existing is not None:
                params["id"] = write_existing["id"]
                conn.execute(
                    """
                    UPDATE profiles SET
                        external_id = COALESCE(:external_id, external_id),
                        institution_id = :institution_id,
                        role = :role,
                        name = :name,
                        skills = :skills,
                        skills_can_teach = :skills_can_teach,
                        interests = :interests,
                        career_goals = :career_goals,
                        company = :company,
                        job_title = :job_title,
                        industry = :industry,
                        headline = :headline,
                        bio = :bio,
                        department = :department,
                        graduation_year = :graduation_year,
                        years_of_experience = :years_of_experience,
                        mentee_slots = :mentee_slots,
                        max_mentees = :max_mentees,
                        active_mentees = :active_mentees,
                        pending_reservations = :pending_reservations,
                        is_active = :is_active,
                        is_verified = :is_verified,
                        accepting_requests = :accepting_requests,
                        availability = :availability,
                        preferred_mentoring_style = :preferred_mentoring_style,
                        meeting_preference = :meeting_preference,
                        availability_schedule = :availability_schedule,
                        reliability_stats = :reliability_stats,
                        average_rating = :average_rating,
                        review_count = :review_count,
                        embedding = :embedding,
                        embedding_model = :embedding_model,
                        embedding_dimension = :embedding_dimension,
                        embedding_updated_at = :embedding_updated_at,
                        profile_text_hash = :profile_text_hash,
                        updated_at = :updated_at
                    WHERE id = :id;
                    """,
                    params,
                )
                row_id = int(write_existing["id"])
            else:
                cursor = conn.execute(
                    """
                    INSERT INTO profiles (
                        external_id, institution_id, role, name, skills, skills_can_teach,
                        interests, career_goals, company, job_title, industry, headline, bio,
                        department, graduation_year, years_of_experience, mentee_slots,
                        max_mentees, active_mentees, pending_reservations, is_active,
                        is_verified, accepting_requests, availability,
                        preferred_mentoring_style, meeting_preference, availability_schedule,
                        reliability_stats, average_rating, review_count, embedding,
                        embedding_model, embedding_dimension, embedding_updated_at,
                        profile_text_hash, created_at, updated_at
                    ) VALUES (
                        :external_id, :institution_id, :role, :name, :skills, :skills_can_teach,
                        :interests, :career_goals, :company, :job_title, :industry, :headline, :bio,
                        :department, :graduation_year, :years_of_experience, :mentee_slots,
                        :max_mentees, :active_mentees, :pending_reservations, :is_active,
                        :is_verified, :accepting_requests, :availability,
                        :preferred_mentoring_style, :meeting_preference, :availability_schedule,
                        :reliability_stats, :average_rating, :review_count, :embedding,
                        :embedding_model, :embedding_dimension, :embedding_updated_at,
                        :profile_text_hash, :created_at, :updated_at
                    );
                    """,
                    params,
                )
                row_id = int(cursor.lastrowid)

        return {"id": row_id, "external_id": external_id_str, "reembedded": needs_embedding}

    def upsert_mentor_profiles_batch(
        self,
        profiles: Sequence[Mapping[str, Any]],
        embedding_service: EmbeddingService,
        *,
        force_reembed: bool = False,
    ) -> list[dict[str, Any]]:
        """Atomically upsert a batch of mentor profiles in one SQLite write transaction."""
        if not profiles:
            return []

        now_iso = _utc_now_iso()
        prepared: list[dict[str, Any]] = []
        ext_ids: list[str] = []

        for profile in profiles:
            external_id = profile.get("external_id") or profile.get("mentor_id") or profile.get("mentorId")
            external_id_str = str(external_id).strip() if external_id is not None else None
            if external_id_str:
                ext_ids.append(external_id_str)

            skills = [str(s).strip() for s in (profile.get("skills") or []) if str(s).strip()]
            skills_can_teach = [
                str(s).strip()
                for s in (profile.get("skills_can_teach") or profile.get("skillsCanTeach") or [])
                if str(s).strip()
            ]
            interests = [
                str(s).strip()
                for s in (
                    profile.get("interests")
                    or profile.get("topics_can_mentor")
                    or profile.get("topicsCanMentor")
                    or profile.get("expertise_tags")
                    or profile.get("expertiseTags")
                    or []
                )
                if str(s).strip()
            ]
            max_mentees = int(_pick_value(profile, "max_mentees", "maxMentees", default=5))
            active_mentees = int(_pick_value(profile, "active_mentees", "activeMentees", default=0))
            pending_res = int(_pick_value(profile, "pending_reservations", "pendingReservations", default=0))
            raw_slots = _pick_value(profile, "mentee_slots", "menteeSlots", default=None)
            mentee_slots = max(0, int(raw_slots)) if raw_slots is not None else max(0, max_mentees - active_mentees - pending_res)
            formatted_text = format_mentor_profile(
                {**profile, "skills": skills, "skills_can_teach": skills_can_teach, "interests": interests}
            )
            text_hash = compute_profile_text_hash(formatted_text, embedding_service.model_name)
            prepared.append(
                {
                    "profile": profile,
                    "external_id_str": external_id_str,
                    "raw_id": profile.get("id"),
                    "skills": skills,
                    "skills_can_teach": skills_can_teach,
                    "interests": interests,
                    "max_mentees": max_mentees,
                    "active_mentees": active_mentees,
                    "pending_res": pending_res,
                    "mentee_slots": mentee_slots,
                    "formatted_text": formatted_text,
                    "text_hash": text_hash,
                }
            )

        # Short read lookup
        existing_by_ext: dict[str, sqlite3.Row] = {}
        with self.connection() as conn:
            for chunk_start in range(0, len(ext_ids), 500):
                chunk = ext_ids[chunk_start : chunk_start + 500]
                placeholders = ",".join("?" for _ in chunk)
                rows = conn.execute(
                    f"SELECT id, external_id, created_at, embedding, profile_text_hash, embedding_model, embedding_dimension, embedding_updated_at FROM profiles WHERE external_id IN ({placeholders});",
                    chunk,
                ).fetchall()
                for row in rows:
                    if row["external_id"]:
                        existing_by_ext[row["external_id"]] = row

        # Batch ONNX inference outside transaction
        embed_targets: list[tuple[int, str]] = []
        for idx, item in enumerate(prepared):
            ext = item["external_id_str"]
            existing = existing_by_ext.get(ext) if ext else None
            existing_vec = deserialize_embedding(existing["embedding"]) if existing is not None else None
            needs_embedding = (
                force_reembed
                or existing is None
                or existing_vec is None
                or existing["profile_text_hash"] != item["text_hash"]
                or existing["embedding_model"] != embedding_service.model_name
                or existing["embedding_dimension"] != embedding_service.dimension
            )
            item["existing"] = existing
            item["needs_embedding"] = needs_embedding
            if needs_embedding and item["formatted_text"]:
                embed_targets.append((idx, item["formatted_text"]))

        vectors_by_idx: dict[int, np.ndarray] = {}
        if embed_targets:
            vecs = embedding_service.embed_documents([t[1] for t in embed_targets])
            for (idx, _), vec in zip(embed_targets, vecs):
                vectors_by_idx[idx] = vec

        results: list[dict[str, Any]] = []
        with self.connection(immediate=True) as conn:
            for idx, item in enumerate(prepared):
                profile = item["profile"]
                external_id_str = item["external_id_str"]
                existing = None
                if external_id_str:
                    existing = conn.execute(
                        "SELECT id, created_at, embedding, embedding_model, embedding_dimension, embedding_updated_at FROM profiles WHERE external_id = ?;",
                        (external_id_str,),
                    ).fetchone()
                if existing is None and item["raw_id"] is not None and str(item["raw_id"]).isdigit():
                    existing = conn.execute(
                        "SELECT id, created_at, embedding, embedding_model, embedding_dimension, embedding_updated_at FROM profiles WHERE id = ?;",
                        (int(item["raw_id"]),),
                    ).fetchone()

                needs_embedding = bool(item["needs_embedding"])
                if needs_embedding:
                    vec = vectors_by_idx.get(idx)
                    if vec is not None:
                        embedding_blob: bytes | None = serialize_embedding(vec)
                        emb_model = embedding_service.model_name
                        emb_dim = embedding_service.dimension
                        emb_updated_at = now_iso
                    else:
                        embedding_blob = None
                        emb_model = None
                        emb_dim = None
                        emb_updated_at = None
                else:
                    src = existing or item["existing"]
                    embedding_blob = bytes(src["embedding"])
                    emb_model = src["embedding_model"]
                    emb_dim = src["embedding_dimension"]
                    emb_updated_at = src["embedding_updated_at"]

                params = {
                    "external_id": external_id_str,
                    "institution_id": str(profile.get("institution_id") or profile.get("institutionId") or "INST-001"),
                    "role": str(profile.get("role") or "mentor"),
                    "name": str(profile.get("name") or "Alumni Mentor"),
                    "skills": _json_dumps(item["skills"]),
                    "skills_can_teach": _json_dumps(item["skills_can_teach"]),
                    "interests": _json_dumps(item["interests"]),
                    "career_goals": str(profile.get("career_goals") or profile.get("careerGoals") or ""),
                    "company": str(profile.get("company") or ""),
                    "job_title": str(profile.get("job_title") or profile.get("jobTitle") or ""),
                    "industry": str(profile.get("industry") or ""),
                    "headline": str(profile.get("headline") or ""),
                    "bio": str(profile.get("bio") or ""),
                    "department": str(profile.get("department") or ""),
                    "graduation_year": profile.get("graduation_year") if profile.get("graduation_year") is not None else profile.get("graduationYear"),
                    "years_of_experience": float(
                        _pick_value(profile, "years_of_experience", "yearsOfExperience", default=0.0)
                    ),
                    "mentee_slots": item["mentee_slots"],
                    "max_mentees": item["max_mentees"],
                    "active_mentees": item["active_mentees"],
                    "pending_reservations": item["pending_res"],
                    "is_active": 1 if profile.get("is_active", True) and not profile.get("is_deleted", False) else 0,
                    "is_verified": 1 if profile.get("is_verified", profile.get("isVerified", True)) else 0,
                    "accepting_requests": 1 if profile.get("accepting_requests", profile.get("acceptingRequests", True)) else 0,
                    "availability": str(profile.get("availability") or "open"),
                    "preferred_mentoring_style": str(profile.get("preferred_mentoring_style") or profile.get("preferredMentoringStyle") or "any"),
                    "meeting_preference": str(profile.get("meeting_preference") or profile.get("meetingPreference") or "remote"),
                    "availability_schedule": _json_dumps(profile.get("availability_schedule") or profile.get("availabilitySchedule") or []),
                    "reliability_stats": _json_dumps(profile.get("reliability_stats") or profile.get("reliabilityStats") or {}),
                    "average_rating": _pick_value(profile, "average_rating", "averageRating", default=None),
                    "review_count": int(_pick_value(profile, "review_count", "reviewCount", default=0)),
                    "embedding": embedding_blob,
                    "embedding_model": emb_model,
                    "embedding_dimension": emb_dim,
                    "embedding_updated_at": emb_updated_at,
                    "profile_text_hash": item["text_hash"],
                    "created_at": existing["created_at"] if existing is not None and existing["created_at"] else now_iso,
                    "updated_at": now_iso,
                }

                if existing is not None:
                    params["id"] = existing["id"]
                    conn.execute(
                        """
                        UPDATE profiles SET
                            external_id = COALESCE(:external_id, external_id),
                            institution_id = :institution_id,
                            role = :role,
                            name = :name,
                            skills = :skills,
                            skills_can_teach = :skills_can_teach,
                            interests = :interests,
                            career_goals = :career_goals,
                            company = :company,
                            job_title = :job_title,
                            industry = :industry,
                            headline = :headline,
                            bio = :bio,
                            department = :department,
                            graduation_year = :graduation_year,
                            years_of_experience = :years_of_experience,
                            mentee_slots = :mentee_slots,
                            max_mentees = :max_mentees,
                            active_mentees = :active_mentees,
                            pending_reservations = :pending_reservations,
                            is_active = :is_active,
                            is_verified = :is_verified,
                            accepting_requests = :accepting_requests,
                            availability = :availability,
                            preferred_mentoring_style = :preferred_mentoring_style,
                            meeting_preference = :meeting_preference,
                            availability_schedule = :availability_schedule,
                            reliability_stats = :reliability_stats,
                            average_rating = :average_rating,
                            review_count = :review_count,
                            embedding = :embedding,
                            embedding_model = :embedding_model,
                            embedding_dimension = :embedding_dimension,
                            embedding_updated_at = :embedding_updated_at,
                            profile_text_hash = :profile_text_hash,
                            updated_at = :updated_at
                        WHERE id = :id;
                        """,
                        params,
                    )
                    row_id = int(existing["id"])
                else:
                    cursor = conn.execute(
                        """
                        INSERT INTO profiles (
                            external_id, institution_id, role, name, skills, skills_can_teach,
                            interests, career_goals, company, job_title, industry, headline, bio,
                            department, graduation_year, years_of_experience, mentee_slots,
                            max_mentees, active_mentees, pending_reservations, is_active,
                            is_verified, accepting_requests, availability,
                            preferred_mentoring_style, meeting_preference, availability_schedule,
                            reliability_stats, average_rating, review_count, embedding,
                            embedding_model, embedding_dimension, embedding_updated_at,
                            profile_text_hash, created_at, updated_at
                        ) VALUES (
                            :external_id, :institution_id, :role, :name, :skills, :skills_can_teach,
                            :interests, :career_goals, :company, :job_title, :industry, :headline, :bio,
                            :department, :graduation_year, :years_of_experience, :mentee_slots,
                            :max_mentees, :active_mentees, :pending_reservations, :is_active,
                            :is_verified, :accepting_requests, :availability,
                            :preferred_mentoring_style, :meeting_preference, :availability_schedule,
                            :reliability_stats, :average_rating, :review_count, :embedding,
                            :embedding_model, :embedding_dimension, :embedding_updated_at,
                            :profile_text_hash, :created_at, :updated_at
                        );
                        """,
                        params,
                    )
                    row_id = int(cursor.lastrowid)

                results.append(
                    {"id": row_id, "external_id": external_id_str, "reembedded": needs_embedding}
                )

        return results

    def reembed_outdated_profiles(
        self,
        embedding_service: EmbeddingService,
        *,
        force: bool = False,
        batch_size: int = 32,
    ) -> dict[str, int]:
        """Batch re-embed profiles whose embedding is missing, invalid, or outdated."""
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM profiles WHERE role IN ('mentor', 'alumni', 'alumni_mentor');"
            ).fetchall()

        to_update: list[tuple[int, str, str]] = []
        skipped = 0
        for row in rows:
            profile = self._row_to_profile(row)
            formatted = format_mentor_profile(profile)
            if not formatted:
                skipped += 1
                continue
            expected_hash = compute_profile_text_hash(formatted, embedding_service.model_name)
            vec = profile["embedding"]
            stale = (
                force
                or vec is None
                or profile["embedding_model"] != embedding_service.model_name
                or profile["embedding_dimension"] != embedding_service.dimension
                or profile["profile_text_hash"] != expected_hash
            )
            if stale:
                to_update.append((profile["id"], formatted, expected_hash))
            else:
                skipped += 1

        if to_update:
            vectors = embedding_service.embed_documents(
                [item[1] for item in to_update], batch_size=batch_size
            )
            now_iso = _utc_now_iso()
            with self.connection() as conn:
                for (row_id, _, text_hash), vec in zip(to_update, vectors):
                    conn.execute(
                        """
                        UPDATE profiles SET
                            embedding = ?,
                            embedding_model = ?,
                            embedding_dimension = ?,
                            embedding_updated_at = ?,
                            profile_text_hash = ?,
                            updated_at = ?
                        WHERE id = ?;
                        """,
                        (
                            serialize_embedding(vec),
                            embedding_service.model_name,
                            embedding_service.dimension,
                            now_iso,
                            text_hash,
                            now_iso,
                            row_id,
                        ),
                    )

        return {"total": len(rows), "reembedded": len(to_update), "up_to_date": skipped}

    def query_eligible_mentors(
        self,
        *,
        institution_id: str | None = None,
        department: str | None = None,
        min_graduation_year: int | None = None,
        max_graduation_year: int | None = None,
        min_years_of_experience: float | None = None,
        exclude_ids: Sequence[str] = (),
        candidate_external_ids: Sequence[str] | None = None,
        embedding_service: EmbeddingService | None = None,
    ) -> list[dict[str, Any]]:
        """Retrieve eligible mentors from SQLite prior to similarity computation.

        Only lazily embeds an individual profile if its stored embedding is missing or
        outdated; otherwise reads the precomputed float32 BLOB directly.
        """
        clauses = [
            "role IN ('mentor', 'alumni', 'alumni_mentor')",
            "is_active = 1",
            "is_verified = 1",
            "accepting_requests = 1",
            "availability = 'open'",
            "mentee_slots > 0",
        ]
        params: list[Any] = []

        if institution_id:
            clauses.append("institution_id = ?")
            params.append(institution_id)
        if department:
            clauses.append("LOWER(department) LIKE ?")
            params.append(f"%{department.strip().lower()}%")
        if min_graduation_year is not None:
            clauses.append("graduation_year >= ?")
            params.append(int(min_graduation_year))
        if max_graduation_year is not None:
            clauses.append("graduation_year <= ?")
            params.append(int(max_graduation_year))
        if min_years_of_experience is not None:
            clauses.append("years_of_experience >= ?")
            params.append(float(min_years_of_experience))

        rows: list[sqlite3.Row] = []
        if candidate_external_ids is not None:
            clean_ext_ids = [str(x).strip() for x in candidate_external_ids if str(x).strip()]
            if not clean_ext_ids:
                return []
            with self.connection() as conn:
                for chunk_start in range(0, len(clean_ext_ids), 500):
                    chunk = clean_ext_ids[chunk_start : chunk_start + 500]
                    placeholders = ",".join("?" for _ in chunk)
                    chunk_clauses = clauses + [f"external_id IN ({placeholders})"]
                    sql = f"SELECT * FROM profiles WHERE {' AND '.join(chunk_clauses)};"
                    rows.extend(conn.execute(sql, [*params, *chunk]).fetchall())
        else:
            sql = f"SELECT * FROM profiles WHERE {' AND '.join(clauses)};"
            with self.connection() as conn:
                rows = conn.execute(sql, params).fetchall()

        exclude_set = {str(x).strip() for x in exclude_ids if str(x).strip()}
        profiles: list[dict[str, Any]] = []
        lazy_updates: list[tuple[int, str, str, str]] = []

        for row in rows:
            profile = self._row_to_profile(row)
            if (
                str(profile["id"]) in exclude_set
                or (profile["external_id"] and profile["external_id"] in exclude_set)
            ):
                continue

            if embedding_service is not None and (
                profile["embedding"] is None
                or profile["embedding_model"] != embedding_service.model_name
                or profile["embedding_dimension"] != embedding_service.dimension
                or not profile["profile_text_hash"]
            ):
                formatted = format_mentor_profile(profile)
                if formatted:
                    expected_hash = compute_profile_text_hash(
                        formatted, embedding_service.model_name
                    )
                    lazy_updates.append(
                        (profile["id"], formatted, expected_hash, str(profile["profile_text_hash"] or ""))
                    )
            profiles.append(profile)

        # Lazily compute & persist ONLY missing/outdated embeddings so future searches skip computation
        if lazy_updates and embedding_service is not None:
            vectors = embedding_service.embed_documents([u[1] for u in lazy_updates])
            now_iso = _utc_now_iso()
            vec_by_id = {
                row_id: (vec, text_hash, prev_hash)
                for (row_id, _, text_hash, prev_hash), vec in zip(lazy_updates, vectors)
            }
            with self.connection(immediate=True) as conn:
                for row_id, (vec, text_hash, prev_hash) in vec_by_id.items():
                    conn.execute(
                        """
                        UPDATE profiles SET
                            embedding = ?,
                            embedding_model = ?,
                            embedding_dimension = ?,
                            embedding_updated_at = ?,
                            profile_text_hash = ?,
                            updated_at = ?
                        WHERE id = ? AND COALESCE(profile_text_hash, '') = ?;
                        """,
                        (
                            serialize_embedding(vec),
                            embedding_service.model_name,
                            embedding_service.dimension,
                            now_iso,
                            text_hash,
                            now_iso,
                            row_id,
                            prev_hash,
                        ),
                    )
            for profile in profiles:
                if profile["id"] in vec_by_id:
                    vec, text_hash, _ = vec_by_id[profile["id"]]
                    profile["embedding"] = vec
                    profile["embedding_model"] = embedding_service.model_name
                    profile["embedding_dimension"] = embedding_service.dimension
                    profile["embedding_updated_at"] = now_iso
                    profile["profile_text_hash"] = text_hash

        return profiles

    def count_mentors(self) -> dict[str, int]:
        with self.connection() as conn:
            total = conn.execute(
                "SELECT COUNT(*) FROM profiles WHERE role IN ('mentor', 'alumni', 'alumni_mentor');"
            ).fetchone()[0]
            embedded = conn.execute(
                "SELECT COUNT(*) FROM profiles WHERE role IN ('mentor', 'alumni', 'alumni_mentor') AND embedding IS NOT NULL;"
            ).fetchone()[0]
            return {"total_mentors": int(total), "embedded_mentors": int(embedded)}
