"""Catalog sync step of the import (ticket #161 plugs in here)."""

from __future__ import annotations

from .models import DatasetSubmission


def sync_catalog(submission: DatasetSubmission) -> None:
    """Create or update published catalog rows for ``submission``'s records.

    Called by ``importer.import_submission`` inside the same database
    transaction as the APPROVED -> IMPORTED transition, after the named graph
    and provenance are written. Ticket #161 implements the body; until then
    this is a deliberate no-op.
    """
    return None
