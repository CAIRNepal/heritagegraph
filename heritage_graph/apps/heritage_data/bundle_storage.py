"""Private storage for uploaded contribution bundles.

Deliberately not Django's default storage: files here are never reachable from
``MEDIA_URL`` and are only returned through permission-checked views.
"""

from __future__ import annotations

import hashlib
import io
import zipfile

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage


def bundle_storage() -> FileSystemStorage:
    root = getattr(settings, "BUNDLE_STORAGE_ROOT", None)
    if not root:
        raise RuntimeError("BUNDLE_STORAGE_ROOT is not configured.")
    # No base_url: there is no public URL for these files.
    return FileSystemStorage(location=str(root), base_url=None)


def build_archive(files: dict[str, bytes]) -> bytes:
    """Deterministic zip of the validated files (same content, same bytes)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, files[name])
    return buf.getvalue()


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def save_archive(project_id, data: bytes) -> str:
    return bundle_storage().save(f"{project_id}/bundle.zip", ContentFile(data))


def delete_archive(path: str) -> None:
    if path:
        bundle_storage().delete(path)
