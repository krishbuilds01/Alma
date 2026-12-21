from __future__ import annotations

import argparse
import os
from pathlib import Path

from fastembed import TextEmbedding

MODEL_NAME = os.getenv("ALMA_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
DEFAULT_CACHE_DIR = Path(
    os.getenv("ALMA_MODEL_CACHE_DIR", str(Path(__file__).resolve().parent.parent / "models_cache"))
)


def dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for filename in files:
            fp = Path(root) / filename
            if fp.is_file() and not fp.is_symlink():
                total += fp.stat().st_size
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description="Download the embedding model for offline CPU inference.")
    parser.add_argument("--model", default=MODEL_NAME, help="Model name (default: ALMA_EMBEDDING_MODEL).")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=DEFAULT_CACHE_DIR,
        help="Target local directory for FastEmbed ONNX model cache.",
    )
    args = parser.parse_args()

    cache_dir: Path = args.cache_dir.resolve()
    cache_dir.mkdir(parents=True, exist_ok=True)

    print(f"Downloading / verifying {args.model} in {cache_dir} ...")
    TextEmbedding(
        model_name=args.model,
        cache_dir=str(cache_dir),
        providers=["CPUExecutionProvider"],
        local_files_only=False,
    )

    offline_model = TextEmbedding(
        model_name=args.model,
        cache_dir=str(cache_dir),
        providers=["CPUExecutionProvider"],
        local_files_only=True,
    )
    sample_vec = next(offline_model.embed(["Backend engineering with Python, FastAPI, and SQL"]))

    size_bytes = dir_size_bytes(cache_dir)
    size_mb = size_bytes / (1024 * 1024)
    print(f"Model ready: {args.model}")
    print(f"Embedding shape: {sample_vec.shape}, dtype: {sample_vec.dtype}")
    print(f"Model cache size on disk: {size_mb:.2f} MB ({size_bytes} bytes)")


if __name__ == "__main__":
    main()
