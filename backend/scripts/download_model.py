"""One-time setup script to download and verify BAAI/bge-small-en-v1.5 into local cache."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from fastembed import TextEmbedding

MODEL_NAME = "BAAI/bge-small-en-v1.5"
DEFAULT_CACHE_DIR = Path(__file__).resolve().parent.parent / "models_cache"


def dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for filename in files:
            fp = Path(root) / filename
            if fp.is_file() and not fp.is_symlink():
                total += fp.stat().st_size
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description="Download BAAI/bge-small-en-v1.5 for offline CPU inference.")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=DEFAULT_CACHE_DIR,
        help="Target local directory for FastEmbed ONNX model cache.",
    )
    args = parser.parse_args()

    cache_dir: Path = args.cache_dir.resolve()
    cache_dir.mkdir(parents=True, exist_ok=True)

    print(f"Downloading / verifying {MODEL_NAME} in {cache_dir} ...")
    model = TextEmbedding(
        model_name=MODEL_NAME,
        cache_dir=str(cache_dir),
        providers=["CPUExecutionProvider"],
        local_files_only=False,
    )

    # Verify offline loading succeeds with local_files_only=True
    offline_model = TextEmbedding(
        model_name=MODEL_NAME,
        cache_dir=str(cache_dir),
        providers=["CPUExecutionProvider"],
        local_files_only=True,
    )
    sample_vec = next(offline_model.embed(["Backend engineering with Python, FastAPI, and SQL"]))

    size_bytes = dir_size_bytes(cache_dir)
    size_mb = size_bytes / (1024 * 1024)
    print(f"Model ready: {MODEL_NAME}")
    print(f"Embedding shape: {sample_vec.shape}, dtype: {sample_vec.dtype}")
    print(f"Model cache size on disk: {size_mb:.2f} MB ({size_bytes} bytes)")


if __name__ == "__main__":
    main()
