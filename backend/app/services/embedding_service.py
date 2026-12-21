from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from pathlib import Path
from typing import TYPE_CHECKING, Any, Iterable, Protocol, Sequence

import numpy as np

from app.config import Settings, get_settings

if TYPE_CHECKING:
    from fastembed import TextEmbedding

logger = logging.getLogger(__name__)

EMBEDDING_DIMENSION = 384
BGE_QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "


class EmbeddingBackendProtocol(Protocol):
    """Minimal protocol satisfied by FastEmbed TextEmbedding or lightweight test mocks."""

    def embed(
        self,
        documents: str | Iterable[str],
        batch_size: int = 256,
        parallel: int | None = None,
        **kwargs: Any,
    ) -> Iterable[np.ndarray]:
        ...

    def passage_embed(self, texts: Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        ...

    def query_embed(self, query: str | Iterable[str], **kwargs: Any) -> Iterable[np.ndarray]:
        ...


def normalize_embedding(
    vector: np.ndarray | Sequence[float], dimension: int = EMBEDDING_DIMENSION
) -> np.ndarray:
    if vector is None:
        raise ValueError("Embedding vector must not be None.")

    arr = np.asarray(vector, dtype=np.float32)
    if arr.ndim != 1 or arr.shape[0] != dimension:
        raise ValueError(f"Invalid embedding shape {arr.shape}; expected ({dimension},).")
    if not np.all(np.isfinite(arr)):
        raise ValueError("Embedding vector contains NaN or infinite values.")
    norm = float(np.linalg.norm(arr))
    if not np.isfinite(norm) or norm <= 1e-12:
        raise ValueError("Embedding vector has zero or invalid L2 norm.")

    normalized = (arr / np.float32(norm)).astype(np.float32, copy=False)
    return normalized


def validate_embedding(
    vector: np.ndarray | Sequence[float], dimension: int = EMBEDDING_DIMENSION
) -> np.ndarray:
    arr = np.asarray(vector, dtype=np.float32)
    if arr.ndim != 1 or arr.shape[0] != dimension:
        raise ValueError(f"Invalid embedding shape {arr.shape}; expected ({dimension},).")
    if not np.all(np.isfinite(arr)):
        raise ValueError("Embedding vector contains NaN or infinite values.")
    norm = float(np.linalg.norm(arr))
    if not np.isfinite(norm) or abs(norm - 1.0) > 1e-2:
        raise ValueError(f"Embedding vector must be L2-normalized (got norm={norm:.6f}).")
    return arr


def cosine_similarity(
    vector_a: np.ndarray | Sequence[float],
    vector_b: np.ndarray | Sequence[float],
) -> float:
    a = np.asarray(vector_a, dtype=np.float32)
    b = np.asarray(vector_b, dtype=np.float32)
    dim = a.shape[0] if a.ndim == 1 else EMBEDDING_DIMENSION
    dot = float(np.dot(normalize_embedding(a, dim), normalize_embedding(b, dim)))
    return float(np.clip(dot, -1.0, 1.0))


def _canonicalize_text(text: str) -> str:
    if not isinstance(text, str):
        raise ValueError("Input text must be a string.")
    cleaned = " ".join(text.strip().split())
    if not cleaned:
        raise ValueError("Input text must not be empty.")
    return cleaned


def format_bge_query(text: str) -> str:
    cleaned = _canonicalize_text(text)
    if cleaned.startswith(BGE_QUERY_INSTRUCTION):
        return cleaned
    return f"{BGE_QUERY_INSTRUCTION}{cleaned}"


class _LRUEmbeddingCache:

    def __init__(self, max_size: int, dimension: int = EMBEDDING_DIMENSION) -> None:
        self.max_size = max(1, int(max_size))
        self.dimension = dimension
        self._store: OrderedDict[tuple[str, str, str, str], np.ndarray] = OrderedDict()
        self._lock = threading.RLock()
        self.hits = 0
        self.misses = 0

    def get(self, key: tuple[str, str, str, str]) -> np.ndarray | None:
        with self._lock:
            vec = self._store.get(key)
            if vec is None:
                self.misses += 1
                return None
            self._store.move_to_end(key)
            self.hits += 1
            return vec.copy()

    def put(self, key: tuple[str, str, str, str], vector: np.ndarray) -> None:
        validated = validate_embedding(vector, self.dimension)
        frozen = validated.astype(np.float32, copy=True)
        frozen.flags.writeable = False

        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = frozen
            while len(self._store) > self.max_size:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self.hits = 0
            self.misses = 0

    def stats(self) -> dict[str, int]:
        with self._lock:
            return {
                "size": len(self._store),
                "max_size": self.max_size,
                "hits": self.hits,
                "misses": self.misses,
            }


class EmbeddingService:
    # query_embed adds the BGE instruction; document embed does not.

    def __init__(
        self,
        settings: Settings | None = None,
        backend: EmbeddingBackendProtocol | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.model_name = self.settings.model_name
        self.model_version = self.settings.model_version
        self.dimension = self.settings.embedding_dimension
        self.cache_dir: Path = self.settings.model_cache_dir
        self._backend: EmbeddingBackendProtocol | None = backend
        self._model_lock = threading.RLock()
        self._lru = _LRUEmbeddingCache(self.settings.lru_cache_max_size, self.dimension)
        self._local_files_only_used: bool | None = None

    @property
    def model_identity(self) -> str:
        # Stored with each embedding; a version bump invalidates old vectors.
        return f"{self.model_name}@{self.model_version}"

    @property
    def is_loaded(self) -> bool:
        return self._backend is not None

    def initialize(self, allow_download: bool | None = None) -> None:
        with self._model_lock:
            if self._backend is not None:
                return

            should_allow_download = (
                self.settings.allow_model_download_on_startup
                if allow_download is None
                else allow_download
            )
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            local_only = not should_allow_download

            logger.info(
                "Loading FastEmbed model=%s cache_dir=%s local_files_only=%s",
                self.model_name,
                self.cache_dir,
                local_only,
            )
            try:
                from fastembed import TextEmbedding
            except ImportError as exc:
                raise RuntimeError(
                    "fastembed is not installed in the active Python environment. "
                    "Set up backend/.venv and run `pip install -r backend/requirements.txt`."
                ) from exc

            self._backend = TextEmbedding(
                model_name=self.model_name,
                cache_dir=str(self.cache_dir),
                threads=self.settings.onnx_threads,
                providers=["CPUExecutionProvider"],
                local_files_only=local_only,
            )
            self._local_files_only_used = local_only

    def _require_backend(self) -> EmbeddingBackendProtocol:
        with self._model_lock:
            if self._backend is None:
                self.initialize(allow_download=False)
            assert self._backend is not None
            return self._backend

    def _cache_key(self, kind: str, normalized_text: str) -> tuple[str, str, str, str]:
        return (kind, self.model_name, self.model_version, normalized_text)

    def embed_document(self, text: str) -> np.ndarray:
        cleaned = _canonicalize_text(text)
        key = self._cache_key("doc", cleaned)
        cached = self._lru.get(key)
        if cached is not None:
            return cached

        with self._model_lock:
            backend = self._require_backend()
            raw_vecs = list(backend.passage_embed([cleaned]))
        if not raw_vecs:
            raise RuntimeError("Embedding backend returned no vector for document.")

        vec = normalize_embedding(raw_vecs[0], self.dimension)
        self._lru.put(key, vec)
        return vec.copy()

    def embed_documents(self, texts: Sequence[str], batch_size: int = 16) -> list[np.ndarray]:
        if not texts:
            return []

        cleaned_texts = [_canonicalize_text(t) for t in texts]
        results: list[np.ndarray | None] = [None] * len(cleaned_texts)
        miss_indices: list[int] = []
        miss_texts: list[str] = []

        for idx, cleaned in enumerate(cleaned_texts):
            key = self._cache_key("doc", cleaned)
            cached = self._lru.get(key)
            if cached is not None:
                results[idx] = cached
            else:
                miss_indices.append(idx)
                miss_texts.append(cleaned)

        if miss_texts:
            with self._model_lock:
                backend = self._require_backend()
                generated = list(backend.embed(miss_texts, batch_size=batch_size))
            if len(generated) != len(miss_texts):
                raise RuntimeError(
                    f"Expected {len(miss_texts)} document embeddings, got {len(generated)}."
                )
            for idx, cleaned, raw_vec in zip(miss_indices, miss_texts, generated):
                vec = normalize_embedding(raw_vec, self.dimension)
                self._lru.put(self._cache_key("doc", cleaned), vec)
                results[idx] = vec.copy()

        return [r for r in results if r is not None]

    def embed_query(self, text: str) -> np.ndarray:
        cleaned = _canonicalize_text(text)
        prefix_trimmed = BGE_QUERY_INSTRUCTION.strip()
        if cleaned.startswith(BGE_QUERY_INSTRUCTION):
            raw_without_prefix = cleaned[len(BGE_QUERY_INSTRUCTION) :].strip()
        elif cleaned.startswith(prefix_trimmed):
            raw_without_prefix = cleaned[len(prefix_trimmed) :].strip()
        else:
            raw_without_prefix = cleaned
        if not raw_without_prefix:
            raise ValueError("Query text must not be empty.")

        key = self._cache_key("query", raw_without_prefix)
        cached = self._lru.get(key)
        if cached is not None:
            return cached

        formatted_query = format_bge_query(raw_without_prefix)
        with self._model_lock:
            backend = self._require_backend()
            raw_vecs = list(backend.query_embed([formatted_query]))
        if not raw_vecs:
            raise RuntimeError("Embedding backend returned no vector for query.")

        vec = normalize_embedding(raw_vecs[0], self.dimension)
        self._lru.put(key, vec)
        return vec.copy()

    def normalize_embedding(self, vector: np.ndarray | Sequence[float]) -> np.ndarray:
        return normalize_embedding(vector, self.dimension)

    def cosine_similarity(
        self,
        vector_a: np.ndarray | Sequence[float],
        vector_b: np.ndarray | Sequence[float],
    ) -> float:
        return cosine_similarity(vector_a, vector_b)

    def get_model_info(self) -> dict[str, Any]:
        return {
            "model_name": self.model_name,
            "model_version": self.model_version,
            "embedding_dimension": self.dimension,
            "dtype": "float32",
            "execution_provider": "CPUExecutionProvider",
            "query_instruction": BGE_QUERY_INSTRUCTION,
            "is_loaded": self.is_loaded,
            "local_files_only": self._local_files_only_used,
            "lru_cache": self._lru.stats(),
        }
