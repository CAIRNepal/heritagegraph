"""Private storage for original submission files (reuses bundle storage root)."""

from __future__ import annotations

from django.core.files.base import ContentFile

from apps.heritage_data.bundle_storage import bundle_storage, sha256_hex  # noqa: F401


def storage_key(submission_id) -> str:
    return f"submissions/{submission_id}/original.ttl"


def save_original(submission_id, data: bytes) -> str:
    return bundle_storage().save(storage_key(submission_id), ContentFile(data))


def read_original(key: str) -> bytes:
    with bundle_storage().open(key, "rb") as fh:
        return fh.read()


def delete_original(key: str) -> None:
    if key:
        bundle_storage().delete(key)


ATTACHMENT_NAMES = ("review_summary", "evidence", "rights")


def save_attachment(submission_id, name: str, data: bytes) -> str:
    return bundle_storage().save(f"submissions/{submission_id}/{name}", ContentFile(data))
