"""File storage abstraction.

Only relative storage keys are persisted in the database. The concrete backend
resolves keys to physical locations, so an S3-compatible implementation can be
added later without touching business logic.
"""

from pathlib import Path
from typing import Protocol

from app.core.config import get_settings


class StorageError(Exception):
    pass


class StorageBackend(Protocol):
    def save(self, key: str, data: bytes) -> None: ...
    def read(self, key: str) -> bytes: ...
    def delete(self, key: str) -> None: ...
    def exists(self, key: str) -> bool: ...
    def local_path(self, key: str) -> Path | None:
        """Return a filesystem path when the backend is local (used for streaming)."""
        ...


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve(self, key: str) -> Path:
        if not key or key.startswith(("/", "\\")) or "\x00" in key:
            raise StorageError("Invalid storage key")
        path = (self.root / key).resolve()
        # Protect against path traversal (`../`) outside the storage root.
        if not path.is_relative_to(self.root):
            raise StorageError("Invalid storage key")
        return path

    def save(self, key: str, data: bytes) -> None:
        path = self._resolve(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def read(self, key: str) -> bytes:
        path = self._resolve(key)
        if not path.is_file():
            raise StorageError("File not found")
        return path.read_bytes()

    def delete(self, key: str) -> None:
        path = self._resolve(key)
        if path.is_file():
            path.unlink()

    def exists(self, key: str) -> bool:
        return self._resolve(key).is_file()

    def local_path(self, key: str) -> Path | None:
        path = self._resolve(key)
        return path if path.is_file() else None


_storage: StorageBackend | None = None


def get_storage() -> StorageBackend:
    global _storage
    if _storage is None:
        settings = get_settings()
        if settings.storage_backend != "local":
            raise StorageError(f"Storage backend '{settings.storage_backend}' is not implemented")
        _storage = LocalStorage(settings.storage_root_path)
    return _storage


def set_storage(storage: StorageBackend | None) -> None:
    """Override the storage backend (used in tests)."""
    global _storage
    _storage = storage
