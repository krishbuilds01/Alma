"""Database migration and batch mentor embedding CLI."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import get_settings
from app.database.db import MentorDatabase
from app.services.embedding_service import EmbeddingService


def main() -> None:
    parser = argparse.ArgumentParser(description="Migrate SQLite mentor profiles schema and embeddings.")
    parser.add_argument(
        "--db-path",
        type=Path,
        default=None,
        help="Path to SQLite database file (defaults to ALMA_SQLITE_DB_PATH).",
    )
    parser.add_argument(
        "--reembed",
        action="store_true",
        help="Generate missing or outdated 384-d BGE embeddings for stored mentor profiles.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Force re-embedding of all mentor profiles even if profile_text_hash matches.",
    )
    args = parser.parse_args()

    settings = get_settings()
    db_path = args.db_path or settings.sqlite_db_path
    db = MentorDatabase(db_path)
    migration_info = db.last_migration_info
    print(f"SQLite schema verified at {db_path}. Added columns: {migration_info['added_columns']}")

    if args.reembed or args.force:
        emb = EmbeddingService(settings)
        emb.initialize(allow_download=False)
        stats = db.reembed_outdated_profiles(emb, force=args.force)
        print(f"Re-embedding complete: {stats}")

    print(f"Database counts: {db.count_mentors()}")


if __name__ == "__main__":
    main()
